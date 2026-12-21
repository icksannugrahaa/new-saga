// Adapter for the LSClient excerpts selected by scripts/build-origin-wasm.mjs.
// All gameplay state lives in WorldState. No Windows clock, heap or host callbacks.
#define EXPORT(name) extern "C" __attribute__((export_name(#name)))
using DWORD = unsigned;
constexpr double FLOAT100 = 100;
constexpr double min(double a, double b) { return a < b ? a : b; }
constexpr double max(double a, double b) { return a > b ? a : b; }

enum State {
    CS_DELAY, CS_RUN, CS_ATTACK, CS_DIE, CS_SPECIAL_MOTION, CS_ETCITEM_MOTION,
    CS_VIEW, CS_LOADING, CS_OBSERVER, CS_DROP_ZONE_DOWN, CS_JUMP, CS_STOP_MOTION,
    CS_FROZEN, CS_ICE_STATE
};
enum Buff { BT_ESCAPE_DROP_ZONE, BT_JUMP_UPDOWN };

// Only the distance along the horizontal force direction is needed. The caller
// projects it onto X/Z before applying the web arena's collision constraints.
struct D3DXVECTOR3 {
    float x = 0, y = 0;
    D3DXVECTOR3 operator*(float s) const { return {x * s, y * s}; }
};

struct Room {
    float friction;
    float GetRoomFriction() const { return friction; }
};

struct ioBaseChar {
    int m_CharState = CS_ATTACK;
    double idleRate = 1, otherRate = 1;
    int interval = 0;
    int GetState() const { return m_CharState; }
    double GetDelayRunGaugeRate() const { return idleRate; }
    double GetEtcGaugeRate() const { return otherRate; }
    int GetDefaultRecoveryGaugeTic() const { return interval; }
    // Eligibility and staff overrides are supplied by the web equipment system.
    bool IsCanUpdateGauge() const { return false; }
    bool HasBuff(Buff) const { return false; }

    DWORD m_dwActionStopDefaultDelay = 0, m_dwActionStopDieDefaultDelay = 0;
    float m_fActionStopDelayRate = 0;
    DWORD CalcActionStopDelay(float, bool);

    float m_fCurJumpPowerAmt = 0, m_fGravityAmt = 0, m_fForcePowerAddRate = 0;
    float m_fJumpPowerRateByBuff = 1;
    DWORD FRAMEGETTIME() const { return 0; } // Unused local in SetJumpPower.
    void SetJumpPower(float);

    Room *m_pCreator = nullptr;
    float m_fForceAmt = 0, m_fForceFrictionRate = 1;
    bool m_bForcePowerLinear = false;
    D3DXVECTOR3 m_vForceDir{1, 0};
    bool IsFloating() const { return false; } // Ground slides only.
    bool IsFloatingState() const { return false; }
    float GetBuffFrictionRate() const { return 1; }
    bool ProcessForceMove(float, D3DXVECTOR3&);
};

struct ioItem {
    double m_fCurSkillGauge = 0, m_fDefaultGauge = 0, m_fRecoverSkillGauge = 0;
    bool m_bUpdateEnableSkillGauge = false;
    DWORD m_dwTicCheckTime = 1, now = 1;
    DWORD FRAMEGETTIME() const { return now; }
    void UpdateNormalSkillGauge(ioBaseChar*, double, bool);
    void ReduceSkillGauge(double);
};

#include "gauge.inc"
#include "jump.inc"
#include "slide.inc"
#include "hitstop.inc"

EXPORT(hitStopMs)
DWORD hitStopMs(float damage, DWORD delay, float rate) {
    ioBaseChar target;
    target.m_dwActionStopDefaultDelay = delay;
    target.m_fActionStopDelayRate = rate;
    // Hero KO transitions are handled separately by the roster system.
    return target.CalcActionStopDelay(damage, false);
}

EXPORT(guardFrame)
DWORD guardFrame(DWORD duration, float m_fWoundedDefenseEnableRate) {
    const struct { DWORD dwFullTime; } m_AnimationTime{duration};
    DWORD dwEnableTime = 0;
    #include "guard.inc"
    // CheckWoundedState uses a strict comparison. At animation end the
    // regular state machine can process a held guard again.
    return dwEnableTime < duration ? dwEnableTime + 1 : duration;
}

EXPORT(recoverGauge)
double recoverGauge(double current, double basePct, bool idle, double idleRate,
                    double otherRate, int interval, int elapsed) {
    if (interval <= 0 || elapsed < 0) return current;
    ioBaseChar owner;
    owner.m_CharState = idle ? CS_DELAY : CS_ATTACK;
    owner.idleRate = idleRate;
    owner.otherRate = otherRate;
    owner.interval = interval;
    ioItem item;
    item.m_fDefaultGauge = basePct;
    item.m_fCurSkillGauge = current;
    // Time since the last shared pulse. The client reserves timestamp 0 for inactive items.
    item.now += elapsed;
    item.UpdateNormalSkillGauge(&owner, 1, true);
    return item.m_fCurSkillGauge;
}

EXPORT(spendGauge)
double spendGauge(double current, double cost) {
    ioItem item;
    item.m_fCurSkillGauge = current;
    item.ReduceSkillGauge(cost);
    return item.m_fCurSkillGauge;
}

EXPORT(launch)
float launch(float velocity, float fBlowPower, float carry, float m_fFloatingBlowDownRate,
             int m_iFloatingWoundedCnt) {
    float fBlowRate;
    #include "decay.inc"
    ioBaseChar target;
    // The web snapshot already combines jump power and accumulated gravity.
    target.m_fCurJumpPowerAmt = velocity;
    target.m_fForcePowerAddRate = carry;
    target.SetJumpPower(fBlowPower);
    return target.m_fCurJumpPowerAmt;
}

// Scratch result, copied immediately by the synchronous JS caller.
struct Slide { float distance, speed; };
EXPORT(groundSlide)
const Slide* groundSlide(float speed, float roomFriction, float rate, float dt) {
    Room room{roomFriction};
    ioBaseChar target;
    target.m_pCreator = &room;
    target.m_fForceAmt = speed;
    target.m_fForceFrictionRate = rate;
    D3DXVECTOR3 movement;
    target.ProcessForceMove(dt, movement);
    static Slide result;
    result = {movement.x, target.m_fForceAmt};
    return &result;
}

// Map the two engine callbacks in ApplyWeaponWoundedChangeState to web decisions.
// Animation, duration, and the exact launch vector are applied by combat.ts.
enum Wound { BTT_M_STIFF = 3, BTT_STAND_KO = 5, BTT_STAND_KO2 = 6,
             BTT_BLOW3 = 8, BTT_M_BLOW = 10, BTT_GETUP = 11 };
enum Reaction { Unchanged, Stagger, Fall };
EXPORT(followUp)
int followUp(int ePreBlowType, int m_BlowTargetType) {
    int eNewBlowType = m_BlowTargetType;
    // Only ground wound chains enter this branch. The web handles airborne hits separately.
    #define IsFloatingState() false
    #define SetWoundedState(...) return eNewBlowType == BTT_STAND_KO && eNewBlowType != incoming ? Stagger : Unchanged
    #define SetBlowWoundedState(...) return Fall
    const int incoming = m_BlowTargetType;
    const float fBlowPower = 0, m_fKOActionBlowPower = 0;
    #include "wound.inc"
    #undef SetBlowWoundedState
    #undef SetWoundedState
    #undef IsFloatingState
}

// Return -1 for ignored input. Otherwise return the timer, including an accepted
// direction before minimum recovery time (it must still update the last side).
EXPORT(flameRecovery)
int flameRecovery(int side, int previous, DWORD lastFrame, DWORD frame,
                  DWORD m_dwStickTicTime, DWORD m_dwFlameMinTime,
                  DWORD m_dwFastGetupValue, DWORD m_dwCurBlowGetUpTime) {
    if (!side) return -1;
    const bool bLeft = side < 0, bRight = side > 0;
    bool m_bPreLeftInput = previous < 0;
    DWORD dwPreGap = 0, dwCurTime = frame + 1, m_dwStickCheckTime = previous ? lastFrame + 1 : 0;
    #include "stick.inc"
    if (!bEnableCheck) return -1;
    const DWORD dwBlowGapTime = frame;
    #include "flame.inc"
    return m_dwCurBlowGetUpTime;
}

#include "gameplay.hpp"
#include "geometry.hpp"
#include "movement.hpp"
