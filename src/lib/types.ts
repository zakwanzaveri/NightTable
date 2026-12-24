export type UserRole = "donor" | "rider" | "hub_manager";
export type VehicleType = "van" | "bike";
export type StorageType =
  | "ac_chafing"
  | "ac_covered"
  | "refrigerated"
  | "open_lawn_covered"
  | "open_uncovered";
export type DishCategory =
  | "rice_meat"
  | "oil_curry"
  | "raw_dairy"
  | "bread_dry"
  | "sweets";
export type DishSafetyStatus = "SAFE" | "URGENT" | "DISCARD";
export type OverallVerdict = "SAFE" | "URGENT" | "BLOCKED";
export type BatchStatus =
  | "OPEN"
  | "ASSIGNED"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "BLOCKED"
  | "EXPIRED";
export type DispatchStatus = "OPEN" | "ASSIGNED" | "IN_TRANSIT" | "DELIVERED";

export interface Profile {
  id: string;
  full_name: string;
  role: UserRole;
  phone: string | null;
  vehicle_type: VehicleType;
  default_venue: string | null;
  default_lat: number | null;
  default_lng: number | null;
  hub_id: string | null;
  created_at: string;
}

export interface Hub {
  id: string;
  name: string;
  area: string;
  lat: number;
  lng: number;
  is_open_night: boolean;
  capacity_meals: number;
  current_demand_meals: number;
  contact_desk: string | null;
  is_verified: boolean;
  created_at: string;
}

export interface FoodBatch {
  id: string;
  donor_id: string | null;
  venue_name: string;
  address_text: string;
  lat: number;
  lng: number;
  thumbnail_base64: string | null;
  hours_since_cooked: number;
  storage_type: StorageType;
  hygiene_sealed: boolean;
  hygiene_clean_utensils: boolean;
  hygiene_dairy_separated: boolean;
  ambient_temp_c: number;
  overall_verdict: OverallVerdict;
  safe_until: string | null;
  total_safe_servings: number;
  discarded_items_count: number;
  status: BatchStatus;
  pickup_pin: string;
  dropoff_pin: string;
  qr_token: string;
  created_at: string;
}

export interface BatchDish {
  id: string;
  batch_id: string;
  name: string;
  category: DishCategory;
  estimated_servings: number;
  ai_confidence: number;
  source: "ai_detected" | "manual_user";
  safety_status: DishSafetyStatus;
  safety_reason: string | null;
}

export interface Dispatch {
  id: string;
  batch_id: string;
  hub_id: string;
  rider_id: string | null;
  required_vehicle: VehicleType;
  distance_km: number;
  eta_minutes: number;
  feasibility_score: number;
  safety_gate_confirmed: boolean;
  status: DispatchStatus;
  picked_up_at: string | null;
  delivered_at: string | null;
  created_at: string;
}

export interface CustodyLog {
  id: string;
  batch_id: string;
  event_type: string;
  actor_role: string;
  notes: string | null;
  created_at: string;
}

export interface DishInput {
  name: string;
  category: DishCategory;
  estimated_servings: number;
  ai_confidence?: number;
  source?: "ai_detected" | "manual_user";
}

export interface HygieneInput {
  hygiene_sealed: boolean;
  hygiene_clean_utensils: boolean;
  hygiene_dairy_separated: boolean;
}

export interface EvaluatedDish extends DishInput {
  ai_confidence: number;
  source: "ai_detected" | "manual_user";
  safety_status: DishSafetyStatus;
  remaining_minutes: number;
  safety_reason: string;
}

export interface TriageResult {
  dishes: EvaluatedDish[];
  overall_verdict: OverallVerdict;
  total_safe_servings: number;
  discarded_items_count: number;
  safe_until_minutes: number;
  warnings: string[];
}

export interface DispatchMatch {
  hub: Hub;
  distance_km: number;
  eta_minutes: number;
  feasibility_score: number;
  required_vehicle: VehicleType;
}
