import type {
  DishInput,
  DishSafetyStatus,
  HygieneInput,
  StorageType,
  TriageResult,
} from "@/lib/types";

type SafetyCategory = DishInput["category"];

const windows: Record<SafetyCategory, Record<StorageType, number>> = {
  raw_dairy: {
    refrigerated: 180,
    ac_chafing: 120,
    ac_covered: 120,
    open_lawn_covered: 90,
    open_uncovered: 60,
  },
  rice_meat: {
    refrigerated: 360,
    ac_chafing: 240,
    ac_covered: 210,
    open_lawn_covered: 165,
    open_uncovered: 120,
  },
  oil_curry: {
    refrigerated: 420,
    ac_chafing: 300,
    ac_covered: 255,
    open_lawn_covered: 210,
    open_uncovered: 150,
  },
  sweets: {
    refrigerated: 300,
    ac_chafing: 300,
    ac_covered: 300,
    open_lawn_covered: 180,
    open_uncovered: 180,
  },
  bread_dry: {
    refrigerated: 360,
    ac_chafing: 360,
    ac_covered: 360,
    open_lawn_covered: 360,
    open_uncovered: 240,
  },
};

function classify(remaining: number): DishSafetyStatus {
  if (remaining <= 20) return "DISCARD";
  if (remaining <= 75) return "URGENT";
  return "SAFE";
}

export function evaluateFoodSafety(input: {
  dishes: DishInput[];
  hoursSinceCooked: number;
  storageType: StorageType;
  hygiene: HygieneInput;
}): TriageResult {
  const { dishes, hoursSinceCooked, storageType, hygiene } = input;
  if (!Number.isFinite(hoursSinceCooked) || hoursSinceCooked < 0) {
    throw new RangeError("hoursSinceCooked must be a non-negative number");
  }

  const hasRawDairy = dishes.some((dish) => dish.category === "raw_dairy");
  const warnings =
    hasRawDairy && !hygiene.hygiene_dairy_separated
      ? ["Dairy was not separated; high cross-contamination risk."]
      : [];
  const evaluated = dishes.map((dish) => {
    if (
      !dish.name.trim() ||
      !Number.isInteger(dish.estimated_servings) ||
      dish.estimated_servings < 0
    ) {
      throw new TypeError("Each dish needs a name and a non-negative integer serving count");
    }

    let maxWindow = windows[dish.category][storageType];
    if (!hygiene.hygiene_sealed) maxWindow -= 30;
    if (!hygiene.hygiene_clean_utensils) maxWindow -= 30;
    const remaining = Math.max(0, maxWindow - hoursSinceCooked * 60);
    const safetyStatus = classify(remaining);
    const reasons = [
      safetyStatus === "DISCARD"
        ? "Remaining safe window is 20 minutes or less."
        : safetyStatus === "URGENT"
          ? "Remaining safe window is 75 minutes or less."
          : "Within the estimated safe holding window.",
    ];
    if (dish.category === "raw_dairy" && !hygiene.hygiene_dairy_separated) {
      reasons.push("Dairy separation was not confirmed.");
    }

    return {
      ...dish,
      ai_confidence: dish.ai_confidence ?? 1,
      source: dish.source ?? "manual_user",
      safety_status: safetyStatus,
      remaining_minutes: remaining,
      safety_reason: reasons.join(" "),
    };
  });

  const rescuable = evaluated.filter((dish) => dish.safety_status !== "DISCARD");
  const safeUntilMinutes = rescuable.length
    ? Math.min(...rescuable.map((dish) => dish.remaining_minutes))
    : 0;
  const overallVerdict =
    rescuable.length === 0
      ? "BLOCKED"
      : safeUntilMinutes <= 75
        ? "URGENT"
        : "SAFE";

  return {
    dishes: evaluated,
    overall_verdict: overallVerdict,
    total_safe_servings: rescuable.reduce(
      (total, dish) => total + dish.estimated_servings,
      0,
    ),
    discarded_items_count: evaluated.filter(
      (dish) => dish.safety_status === "DISCARD",
    ).length,
    safe_until_minutes: safeUntilMinutes,
    warnings,
  };
}
