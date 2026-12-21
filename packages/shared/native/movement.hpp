#pragma once

struct Direction { double x, z, magnitude; };
EXPORT(normalizeInput)
const Direction* normalizeInput(double x, double z) {
    x = __builtin_isfinite(x) ? clamp(x, -1, 1) : 0;
    z = __builtin_isfinite(z) ? clamp(z, -1, 1) : 0;
    const double raw = length2(x, z);
    const double scale = raw > 1 ? 1 / raw : 1;
    static Direction dir;
    dir = raw < 0.08 ? Direction{0, 0, 0} : Direction{x * scale, z * scale, min(1, raw)};
    return &dir;
}

EXPORT(movementRate)
double movementRate(double base, double haste, double parrot, double dragon, double small,
                    double cloak, double venom, double toxic) {
    return max(0.2, 1 + (haste + parrot + dragon + small + cloak + venom + toxic) / (100 * base));
}

EXPORT(steer)
const Pair* steer(double vx, double vz, double x, double z, double speed, double rate,
                  double airRate, double acceleration, double dt, bool airborne) {
    const double dx = x * speed * rate * airRate - vx;
    const double dz = z * speed * rate * airRate - vz;
    double step = acceleration * dt;
    if (!airborne) {
        if (vx * x + vz * z < 0) step *= 2;
        const double distance = length2(dx, dz);
        step = distance > 0 ? step / distance : 1;
    }
    static Pair result;
    result = {vx + dx * min(1, step), vz + dz * min(1, step)};
    return &result;
}

EXPORT(friction)
const Pair* friction(double vx, double vz, double rate, double dt) {
    const double factor = max(0, 1 - rate * dt);
    vx *= factor;
    vz *= factor;
    static Pair result;
    result = {__builtin_fabs(vx) < 0.02 ? 0 : vx, __builtin_fabs(vz) < 0.02 ? 0 : vz};
    return &result;
}

EXPORT(fallSpeed)
double fallSpeed(double vy, double gravity, double scale, int juggleCount, double step,
                 double maxScale, double roomGravity, double roomRate, double overrideGravity,
                 double reboundRate, double floatGravity, double terminal, double dt) {
    if (juggleCount >= 0) {
        scale = min(maxScale, scale + step * juggleCount);
        if (vy < 0) scale *= 1.16;
    }
    if (roomRate > 0) scale = roomGravity / gravity * roomRate;
    if (overrideGravity >= 0) scale = overrideGravity / gravity;
    if (reboundRate > 0) scale = roomGravity / gravity * reboundRate;
    if (!__builtin_isnan(floatGravity)) scale = floatGravity / gravity;
    return max(-terminal, vy - gravity * scale * dt);
}

struct Motion { double x, y, z, vy; };
EXPORT(integrate)
const Motion* integrate(double x, double y, double z, double vx, double vy, double vz,
                        double dt, double correctionX, double correctionZ, double gravity) {
    vy -= gravity * dt;
    static Motion result;
    result = {x + (vx * dt + correctionX), y + vy * dt, z + (vz * dt + correctionZ), vy};
    return &result;
}

EXPORT(shotScore)
double shotScore(double dx, double dy, double dz, double forwardX, double forwardZ, double range,
                 double minDot, double offset, double travel, bool airShot, double maxSlope) {
    const double dist = length2(dx, dz);
    if (dist < 0.05 || dist > range) return -1;
    const double alignment = (dx * forwardX + dz * forwardZ) / dist;
    if (alignment < minDot) return -1;
    const double height = __builtin_fabs(dy);
    if (airShot) {
        if (length2(dist, height) > offset + travel) return -1;
    } else {
        if (height > 0.8 + maxSlope * dist) return -1;
        if (dist > offset + travel / length2(1, min(maxSlope, height / dist))) return -1;
    }
    return dist * (1 + 8 * (1 - alignment));
}

EXPORT(aimPoint)
const Pair* aimPoint(double x, double z, double dx, double dz, double speed, double dt, double range) {
    x += dx * speed * dt;
    z += dz * speed * dt;
    const double scale = max(1, length2(x, z) / range);
    static Pair result;
    result = {x / scale, z / scale};
    return &result;
}
