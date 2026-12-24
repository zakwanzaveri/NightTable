import type { DispatchMatch, Hub, VehicleType } from "@/lib/types";

const radians = (degrees: number) => (degrees * Math.PI) / 180;

export function haversineKm(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
): number {
  const earthRadiusKm = 6371;
  const latitudeDelta = radians(to.lat - from.lat);
  const longitudeDelta = radians(to.lng - from.lng);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(from.lat)) *
      Math.cos(radians(to.lat)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(a));
}

export function matchDispatch(input: {
  origin: { lat: number; lng: number };
  hubs: Hub[];
  servings: number;
  safeUntilMinutes: number;
}): DispatchMatch | null {
  const { origin, hubs, servings, safeUntilMinutes } = input;
  const matches = hubs.flatMap((hub) => {
    if (!hub.is_open_night || hub.current_demand_meals <= 0) return [];
    const distance = haversineKm(origin, { lat: hub.lat, lng: hub.lng });
    const eta = Math.ceil((distance / 30) * 60) + 5;
    if (eta >= safeUntilMinutes - 15) return [];

    const proximityScore = Math.max(0, 100 - (distance / 25) * 100);
    const demandScore = Math.min(
      100,
      (hub.current_demand_meals / Math.max(servings, 1)) * 100,
    );
    const safetyScore = Math.max(
      0,
      Math.min(100, ((safeUntilMinutes - eta - 15) / 120) * 100),
    );
    return [
      {
        hub,
        distance_km: Number(distance.toFixed(2)),
        eta_minutes: eta,
        feasibility_score: Number(
          (
            proximityScore * 0.45 +
            demandScore * 0.35 +
            safetyScore * 0.2
          ).toFixed(2),
        ),
        required_vehicle: (servings > 40 ? "van" : "bike") as VehicleType,
      },
    ];
  });

  return matches.sort(
    (left, right) => right.feasibility_score - left.feasibility_score,
  )[0] ?? null;
}
