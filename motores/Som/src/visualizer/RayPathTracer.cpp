#include "RayPathTracer.h"
#include "../math/Ray.h"
#include <cmath>
#include <algorithm>

namespace acoustics {

namespace {
Vec3 closestPointOnSegment(const Vec3& p0, const Vec3& p1, const Vec3& target) {
    Vec3 segment = p1 - p0;
    float segLenSq = segment.lengthSquared();
    if (segLenSq < 1e-12f) return p0;
    float t = (target - p0).dot(segment) / segLenSq;
    t = std::clamp(t, 0.0f, 1.0f);
    return p0 + segment * t;
}
} // namespace

std::vector<RayPath> RayPathTracer::trace(const Scene& scene, const Source& source,
                                           const Listener& listener,
                                           int numRays, int maxBounces,
                                           float speedOfSound, float maxDistanceMeters) {
    std::vector<RayPath> paths;
    paths.reserve(numRays);

    std::vector<Vec3> directions = fibonacciSphere(numRays);

    for (const Vec3& dir0 : directions) {
        RayPath path;
        Vec3 origin = source.position;
        Vec3 direction = dir0;
        float totalDistance = 0.0f;

        path.points.push_back(origin);
        path.arrivalTime.push_back(0.0f);

        for (int bounce = 0; bounce <= maxBounces; ++bounce) {
            Ray ray(origin, direction);
            float remaining = maxDistanceMeters - totalDistance;
            if (remaining <= 0.0f) break;

            auto hit = scene.intersect(ray, remaining);
            Vec3 segmentEnd = hit ? hit->point : ray.at(remaining);

            Vec3 closest = closestPointOnSegment(origin, segmentEnd, listener.position);
            if ((closest - listener.position).length() <= listener.radius) {
                path.reachesListener = true;
            }

            if (!hit) {
                totalDistance += remaining;
                path.points.push_back(segmentEnd);
                path.arrivalTime.push_back(totalDistance / speedOfSound);
                break;
            }

            totalDistance += hit->t;
            path.points.push_back(hit->point);
            path.arrivalTime.push_back(totalDistance / speedOfSound);

            origin = hit->point;
            direction = direction.reflect(hit->normal);
        }

        paths.push_back(std::move(path));
    }

    return paths;
}

} // namespace acoustics
