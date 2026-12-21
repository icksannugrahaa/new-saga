#pragma once

// These collision shapes belong to the web simulation. No DirectX or ioOpcode
// objects cross the ABI. A box is 12 doubles: its center and three half axes.
struct Vec3 {
    double x, y, z;
    Vec3 operator+(Vec3 v) const { return {x + v.x, y + v.y, z + v.z}; }
    Vec3 operator-(Vec3 v) const { return {x - v.x, y - v.y, z - v.z}; }
    Vec3 operator*(double k) const { return {x * k, y * k, z * k}; }
    double dot(Vec3 v) const { return x * v.x + y * v.y + z * v.z; }
};
inline double clamp(double x, double lo, double hi) { return max(lo, min(x, hi)); }
inline double length2(double x, double z) {
    // Scale first to keep the same precision as Math.hypot in the old simulator.
    const double hi = max(__builtin_fabs(x), __builtin_fabs(z));
    const double lo = min(__builtin_fabs(x), __builtin_fabs(z));
    if (hi == 0) return 0;
    const double ratio = lo / hi;
    return hi * __builtin_sqrt(1 + ratio * ratio);
}

struct ContactBox {
    Vec3 center;
    Vec3 axes[3];
};
static_assert(sizeof(ContactBox) == 12 * sizeof(double));
static ContactBox box;
EXPORT(boxBuffer)
ContactBox* boxBuffer() { return &box; }

EXPORT(transformBox)
void transformBox(double x, double y, double z, double sine, double cosine, double scale) {
    auto rotate = [=](Vec3 v) -> Vec3 {
        return {v.x * cosine + v.z * sine, v.y * scale, v.z * cosine - v.x * sine};
    };
    box.center = rotate(box.center) + Vec3{x, y, z};
    for (auto &axis : box.axes) axis = rotate(axis);
}

EXPORT(impactPoint)
const Vec3* impactPoint(double x, double y, double z, double height) {
    const auto delta = Vec3{x, y + height / 2, z} - box.center;
    static Vec3 point;
    point = box.center;
    for (auto axis : box.axes) {
        const double size = axis.dot(axis);
        if (size > 0) point = point + axis * clamp(delta.dot(axis) / size, -1, 1);
    }
    return &point;
}

EXPORT(touchesFighter)
bool touchesFighter(double x, double y, double z, double radius, double height) {
    const auto delta = Vec3{x, y + height / 2, z} - box.center;
    auto separated = [&](Vec3 n) {
        double reach = radius * length2(n.x, n.z) + height / 2 * __builtin_fabs(n.y);
        for (auto axis : box.axes) reach += __builtin_fabs(n.dot(axis));
        return __builtin_fabs(delta.dot(n)) > reach + 1e-7;
    };
    if (separated({0, 1, 0})) return false;
    for (auto axis : box.axes)
        if (separated(axis) || separated({-axis.z, 0, axis.x})) return false;
    // Include horizontal normals from the eight corners to the cylinder axis.
    for (int i = 0; i < 8; ++i) {
        auto corner = delta;
        for (int j = 0; j < 3; ++j)
            corner = corner - box.axes[j] * ((i & (1 << j)) ? 1 : -1);
        corner.y = 0;
        if (separated(corner)) return false;
    }
    return true;
}

EXPORT(sphereHit)
bool sphereHit(double x, double y, double z, double r, double cx, double cy, double cz,
               double radius, double height) {
    const double dx = x - cx, dz = z - cz, dy = y - clamp(y, cy, cy + height);
    return dx * dx + dy * dy + dz * dz <= (r + radius) * (r + radius);
}

EXPORT(boxHit)
bool boxHit(double x, double y, double z, double w, double h, double d, double sine,
            double cosine, double cx, double cy, double cz, double radius, double height) {
    if (y + h / 2 < cy || y - h / 2 > cy + height) return false;
    const double lx = (cx - x) * cosine - (cz - z) * sine;
    const double lz = (cx - x) * sine + (cz - z) * cosine;
    const double rx = lx - clamp(lx, -w / 2, w / 2);
    const double rz = lz - clamp(lz, -d / 2, d / 2);
    return rx * rx + rz * rz <= radius * radius;
}

struct Pair { double x, z; };
EXPORT(separate)
const Pair* separate(double dx, double dy, double dz, double radius) {
    const double distance = length2(dx, dz);
    if (__builtin_fabs(dy) > 1.3 || distance >= radius) return nullptr;
    const double push = (radius - distance) * 0.5;
    static Pair result;
    result = distance < 0.001 ? Pair{push, 0} : Pair{dx / distance * push, dz / distance * push};
    return &result;
}

// A negative hp denotes an unbreakable pillar. An absent result means no contact.
struct Wall { double x, z, vx, vy, vz, hp, bounced; };
EXPORT(wallContact)
const Wall* wallContact(double x, double z, double vx, double vy, double vz, double radius,
                        double cx, double cz, double halfWidth, double halfDepth, double hp,
                        bool vulnerable, bool bounced, double threshold, double lift) {
    const double dx = x - clamp(x, cx - halfWidth, cx + halfWidth);
    const double dz = z - clamp(z, cz - halfDepth, cz + halfDepth);
    const double sq = dx * dx + dz * dz;
    if (sq >= radius * radius) return nullptr;
    const bool railing = hp >= 0;
    const double dist = __builtin_sqrt(sq);
    double nx, nz;
    if (dist > 0.0001) {
        nx = dx / dist;
        nz = dz / dist;
    } else if (railing) {
        nx = cx > 0 ? -1 : 1;
        nz = 0;
    } else {
        const double len = length2(cx, cz);
        nx = -cx / (len ? len : 1);
        nz = -cz / (len ? len : 1);
    }
    const double push = dist > 0.0001 ? radius - dist : radius;
    const double dot = vx * nx + vz * nz;
    const bool impact = vulnerable && (railing || !bounced) &&
        dot < (railing ? -0.8 : -1.0) && length2(vx, vz) >= (railing ? 4.5 : threshold);
    if (impact && railing) hp = max(0, hp - 25);
    const bool rebound = impact && !bounced && hp != 0;
    if (rebound) {
        vx = (vx - 2 * dot * nx) * 0.65;
        vz = (vz - 2 * dot * nz) * 0.65;
        vy = max(vy, lift);
    } else if (!impact && dot < 0) {
        vx -= dot * nx;
        vz -= dot * nz;
    }
    static Wall hit;
    hit = {x + nx * push, z + nz * push, vx, vy, vz, hp, double(rebound)};
    return &hit;
}

static double triangleY(double x, double z, double ax, double ay, double az, double bx, double by,
                 double bz, double cx, double cy, double cz) {
    const double dx = x - ax, dz = z - az;
    bx -= ax; bz -= az; cx -= ax; cz -= az;
    const double det = bx * cz - bz * cx;
    if (det == 0) return -__builtin_inf();
    const double b = (dx * cz - dz * cx) / det;
    const double c = (bx * dz - bz * dx) / det;
    if (b < -1e-6 || c < -1e-6 || b + c > 1.000001) return -__builtin_inf();
    return ay + b * (by - ay) + c * (cy - ay);
}

// A typical grid cell fits in one call. Larger custom maps can stream as many
// chunks as needed without growing memory or invalidating JS typed array views.
static double terrain[64 * 9];
EXPORT(terrainBuffer)
double* terrainBuffer() { return terrain; }

EXPORT(floorHeight)
double floorHeight(double x, double z, double ceiling, unsigned count) {
    double best = -__builtin_inf();
    for (unsigned i = 0; i < count && i < sizeof(terrain) / sizeof(double); i += 9) {
        const double* v = terrain + i;
        const double y = triangleY(x, z, v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8]);
        if (y <= ceiling && y > best) best = y;
    }
    return best;
}
