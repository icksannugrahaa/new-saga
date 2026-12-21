#pragma once

// LSClient uses a weapon attribute and an owner modifier at release. The web
// rules have fixed base damage and no team-size adjustment.
struct Weapon {
    double m_fDamageRate;
    const Weapon* GetAttribute() const { return this; }
    double damage(double m_fOwnerChargeDamageRate, double m_fOwnerDamageRate) const {
        double fFinalDamage;
        const double fExtraRate = 1;
        #include "chargeDamage.inc"
        #include "finalDamage.inc"
    }
};

EXPORT(weaponDamage)
double weaponDamage(double base, double charge, double fullRate, double fire, double giant, double sight) {
    return Weapon{base}.damage(1 + charge * (fullRate - 1), fire * giant) * sight;
}

EXPORT(receiveDamage)
double receiveDamage(double damage, bool immune, bool breaksGuard, double ward, double mine,
                     double cold, double backGuard, double reflex, double giant) {
    if (immune) return 0;
    double rate = ward * mine * cold;
    if (!breaksGuard) rate *= backGuard * reflex;
    const double amount = damage * (rate * giant);
    // Snap only the final damage to whole HP. Match Math.round at half points.
    const double integer = __builtin_floor(amount);
    return integer + (amount - integer >= 0.5);
}

struct Reflect {
    double m_fReflectPowerRate, m_fReflectMinPower, m_fReflectMaxPower;
    #include "reflect.inc"
};
EXPORT(reflectPush)
double reflectPush(double damage, double rate, double low, double high) {
    return Reflect{rate, low, high}.GetReflectPower(damage) / 100;
}

EXPORT(guardHit)
double guardHit(double guard, double cost, double dot, double threshold, bool bothSides, bool breaks) {
    if (breaks || (!bothSides && dot < threshold)) return -1;
    return max(0, guard - cost);
}

EXPORT(remainingHp)
double remainingHp(double hp, double damage, bool dropped) {
    const double remaining = hp - damage;
    return damage > 0 && remaining <= 0 && dropped ? 1 : max(0, remaining);
}

EXPORT(periodicHp)
double periodicHp(double hp, double cap, int remaining, int duration, int period, double amount) {
    if (remaining <= 0 || period <= 0 || hp <= 0) return hp;
    const int elapsed = duration - remaining + 1;
    if (elapsed <= 0 || elapsed % period) return hp;
    const int pulse = elapsed / period;
    // Positive fractional healing carries across pulses. Poison leaves 1 HP.
    const double fAmt = amount < 0 ? amount :
        __builtin_floor(pulse * amount) - __builtin_floor((pulse - 1) * amount);
    struct { double m_fCurValue, m_fMaxValue; } m_HP{hp, cap};
    #include "hp.inc"
    return amount < 0 ? max(1, m_HP.m_fCurValue) : m_HP.m_fCurValue;
}

// Slot eligibility depends on equipment and is supplied by the snapshot adapter.
// The LSClient minimum-rate comparison keeps the earlier slot on a tie.
struct GaugeSlot {
    double percent;
    double GetCurSkillGuage() const { return percent; }
    double GetMaxSkillGauge(int) const { return 100; }
    int GetCharName() const { return 0; }
};
EXPORT(lowestGauge)
int lowestGauge(double weapon, double armor, double helm, double trinket) {
    const GaugeSlot slots[] = {{weapon}, {armor}, {helm}, {trinket}};
    int iSlot = -1;
    double fGaugeRate = 1;
    for (int i = 0; i < 4; i++) {
        const auto *pItem = &slots[i];
        if (pItem->percent < 0) continue;
        const auto *m_pOwner = pItem;
        #include "lowest.inc"
    }
    return iSlot;
}

EXPORT(restoreGauge)
double restoreGauge(double current, double points, double capacity) {
    return capacity > 0 ? min(100, current + 100 * points / capacity) : current;
}
EXPORT(cooldown)
double cooldown(double current, double cost, double totalTicks) {
    return __builtin_ceil(totalTicks * (max(0, cost - current - 1e-7) / 100));
}

// Laser charge is measured in fractional milliseconds on a fixed 60 Hz clock.
struct Magazine { double ammo, elapsed; };
EXPORT(reload)
const Magazine* reload(double current, double capacity, int elapsed, int duration,
                       double dtMs, bool laser, bool guarding, bool refill) {
    static Magazine result;
    result = {refill ? capacity : current, 0};
    if (refill || current == capacity) return &result;
    if (laser) {
        double m_dwCurCoolTime = current, m_dwMaxCoolTime = capacity, dwGapTime = dtMs;
        #include "laserRecharge.inc"
        result.ammo = m_dwCurCoolTime;
    } else if (guarding && duration > 0) {
        result.elapsed = elapsed + 1;
        if (__builtin_floor(result.elapsed * capacity / duration) > __builtin_floor(elapsed * capacity / duration))
            result.ammo = min(capacity, current + 1);
    }
    return &result;
}

EXPORT(spendRound)
double spendRound(double m_dwCurCoolTime, double m_dwNeedCoolTime) {
    if (m_dwCurCoolTime < m_dwNeedCoolTime) return -1;
    #include "laserSpend.inc"
    return m_dwCurCoolTime;
}

EXPORT(chargePower)
double chargePower(int frame, int duration, bool released) {
    return duration <= 0 ? 1 : min(1, max(0, (frame - int(released)) / double(duration)));
}

struct InputState { double buffered, timer, held; };
EXPORT(captureInput)
const InputState* captureInput(unsigned buttons, unsigned previous, unsigned buffered, int timer,
                              int held, bool frozen, unsigned swapMask, unsigned attack, int window) {
    if (!frozen && timer > 0 && --timer == 0) buffered = 0;
    unsigned pressed = buttons & ~previous & ~swapMask;
    const unsigned slot = buttons & swapMask;
    if (slot && slot != (previous & swapMask)) {
        buffered &= ~swapMask;
        pressed |= slot;
    }
    if (pressed) {
        buffered |= pressed;
        timer = window;
    }
    static InputState result;
    result = {double(int(buffered)), double(timer), buttons & attack ? held + 1.0 : 0};
    return &result;
}

EXPORT(skillReady)
bool skillReady(double gauge, double cost, bool passive) {
    return !passive && gauge + 1e-7 >= cost;
}
EXPORT(canCast)
bool canCast(bool grounded, bool down, bool stunned, bool airSkill, bool downSkill,
             bool escapeSkill, double hp, double hpCost) {
    if (hpCost > 0 && hp <= hpCost) return false;
    if (!grounded && !airSkill) return false;
    return down ? downSkill : !stunned || escapeSkill;
}

EXPORT(chargeBranch)
int chargeBranch(int frame, int held, double threshold, bool blocked) {
    if (blocked || frame != 1 || held <= 1 || threshold <= 0) return 0;
    return held >= threshold ? 2 : 1; // keep charging, or start the alternate attack
}

EXPORT(gaugeElapsed)
int gaugeElapsed(double tick, int hz, int interval) {
    const double last = __builtin_floor((tick - 1) * 1000 / (hz * interval)) * interval;
    return int(__builtin_floor(tick * 1000 / hz) - last);
}

EXPORT(guardRecovery)
double guardRecovery(double current, double cap, bool blocked, int delay, double rate, double dt) {
    return blocked || delay || current >= cap ? current : min(cap, current + rate * dt);
}

EXPORT(buffDuration)
int buffDuration(int current, int duration, bool self, double radius, double dx, double dy, double dz) {
    if (!self && (radius <= 0 || dx * dx + dy * dy + dz * dz > radius * radius)) return current;
    return current > duration ? current : duration;
}

// The JS adapter writes all active timers in one batch, never retaining per-player state.
static double timers[64];
EXPORT(timerBuffer)
double* timerBuffer() { return timers; }
EXPORT(tickTimers)
void tickTimers(unsigned count) {
    for (unsigned i = 0; i < count && i < sizeof(timers) / sizeof(double); ++i)
        if (timers[i] > 0) --timers[i];
}

// The web FSM stores the last animation frame inclusively. LSClient COMPARE
// uses an exclusive end, so the adapter adds one at the boundary.
EXPORT(comboReserve)
int comboReserve(int frame, int start, int last, bool pressed, bool branched) {
    if (!pressed || start < 0) return 0;
    const int dwPastTime = frame, m_dwComboCheckTime = start, dwEndCheckTime = last + 1;
    bool m_bAttackReserved = false;
    #include "compare.inc"
    #include "reserve.inc"
    #undef COMPARE
    if (m_bAttackReserved) return 1;
    return branched ? -1 : 0; // Discard early presses on branching swings.
}

EXPORT(chainWindow)
bool chainWindow(int frame, int start, int end, int duration, bool automatic, bool held,
                 bool hasAmmo, bool pressed) {
    if (automatic) return frame >= duration && held && hasAmmo;
    return start >= 0 && frame >= start && frame <= end && pressed;
}

EXPORT(cancelGuard)
bool cancelGuard(int frame, int startup, int active, bool grounded, bool guarding) {
    return grounded && guarding && (frame < startup || frame >= startup + active);
}

EXPORT(recoverAttack)
bool recoverAttack(int frame, int activeEnd, bool rolling, bool boxer, bool knightHit,
                   bool dash, bool jump) {
    const int elapsed = frame - activeEnd;
    return (rolling && elapsed >= 8 && dash) || (boxer && elapsed >= 5 && dash) ||
           (knightHit && elapsed >= 6 && (jump || dash));
}

EXPORT(exitCombo)
bool exitCombo(int frame, int activeEnd, int motionEnd, bool heavy, bool reserved, bool moving) {
    return moving && !reserved && frame >= motionEnd && frame - activeEnd >= (heavy ? 5 : 3);
}

enum HitState { Hitstun, AirJuggle, Faint, KneelFaint };
struct WoundResult { double state, type, collapse, airStun; };
EXPORT(woundResult)
const WoundResult* woundResult(int previous, int incoming, bool grounded, bool juggling,
                               bool refreshStun, bool launches, bool burning, bool faint, bool lowArrow) {
    const int reaction = previous < 0 ? Unchanged : followUp(previous, incoming);
    const bool fall = !refreshStun && reaction == Fall;
    const bool airStun = refreshStun && !grounded;
    const bool stand = incoming == BTT_GETUP || incoming == 12;
    const int type = reaction == Stagger ? BTT_STAND_KO : incoming == 12 ? BTT_STAND_KO2 : incoming;
    HitState state = Hitstun;
    if (!airStun && !stand && (!grounded || juggling || launches || fall || burning))
        state = AirJuggle;
    else if (faint || reaction == Stagger || incoming == 12)
        state = type == BTT_STAND_KO2 ? KneelFaint : Faint;
    static WoundResult result;
    result = {double(state), double(type), double(fall && grounded && lowArrow), double(airStun)};
    return &result;
}

EXPORT(liftSpeed)
double liftSpeed(double velocity, double power, bool bounce, bool collapse, bool savageAir,
                 int count, double carry, double decay, double minimum, double step) {
    if (bounce) return launch(velocity, power, carry, 0, 0);
    if (collapse) return 0;
    if (savageAir) return launch(velocity, power, carry, decay, count);
    return max(3.6, power * max(minimum, 1 - count * step));
}
