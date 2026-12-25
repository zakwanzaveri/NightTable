import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";
import { isRecord, jsonError } from "@/lib/api";
import { evaluateFoodSafety } from "@/lib/safetyEngine";
import type {
  DishCategory,
  DishInput,
  HygieneInput,
  StorageType,
} from "@/lib/types";

export const runtime = "nodejs";

const categories: DishCategory[] = [
  "rice_meat",
  "oil_curry",
  "raw_dairy",
  "bread_dry",
  "sweets",
];
const storageTypes: StorageType[] = [
  "ac_chafing",
  "ac_covered",
  "refrigerated",
  "open_lawn_covered",
  "open_uncovered",
];

function fallback(hygiene: HygieneInput, storageType: StorageType, hours: number) {
  const triage = evaluateFoodSafety({
    dishes: [],
    hygiene,
    storageType,
    hoursSinceCooked: hours,
  });
  return NextResponse.json({
    ...triage,
    fallback_used: true,
    needs_manual_review: true,
    message: "Dish detection is unavailable. Add and review dishes manually before posting.",
  });
}

function parseImage(imageBase64: string): { data: string; mimeType: string } | null {
  const match = imageBase64.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\r\n]+)$/);
  if (match) return { mimeType: match[1], data: match[2].replace(/\s/g, "") };
  if (/^[A-Za-z0-9+/=\r\n]+$/.test(imageBase64)) {
    return { mimeType: "image/jpeg", data: imageBase64.replace(/\s/g, "") };
  }
  return null;
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError("Request body must be valid JSON.");
  }
  if (!isRecord(payload)) return jsonError("Request body must be a JSON object.");

  const { imageBase64, hoursSinceCooked, storageType, hygiene } = payload;
  if (
    typeof imageBase64 !== "string" ||
    imageBase64.length > 7_000_000 ||
    typeof hoursSinceCooked !== "number" ||
    !Number.isFinite(hoursSinceCooked) ||
    hoursSinceCooked < 0 ||
    typeof storageType !== "string" ||
    !storageTypes.includes(storageType as StorageType) ||
    !isRecord(hygiene) ||
    typeof hygiene.hygiene_sealed !== "boolean" ||
    typeof hygiene.hygiene_clean_utensils !== "boolean" ||
    typeof hygiene.hygiene_dairy_separated !== "boolean"
  ) {
    return jsonError("Image, cooking time, storage type, and hygiene values are required.");
  }
  const image = parseImage(imageBase64);
  if (!image) return jsonError("Image must be JPEG, PNG, or WebP base64 data.");
  const typedStorage = storageType as StorageType;
  const typedHygiene: HygieneInput = {
    hygiene_sealed: hygiene.hygiene_sealed,
    hygiene_clean_utensils: hygiene.hygiene_clean_utensils,
    hygiene_dairy_separated: hygiene.hygiene_dairy_separated,
  };
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return fallback(typedHygiene, typedStorage, hoursSinceCooked);

  try {
    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [
        {
          parts: [
            { inlineData: { mimeType: image.mimeType, data: image.data } },
            {
              text: "Identify each distinct Pakistani/Desi food dish visible. Estimate servings conservatively. Return only dishes with a recognizable category and use one of: rice_meat (biryani, pulao), oil_curry (qorma, karahi, nihari), raw_dairy (raita, dahi, mayo), bread_dry (naan, roti), sweets. Return JSON with an items array, each item containing name, category, estimated_servings (integer), confidence (0 to 1). Do not assess food safety.",
            },
          ],
        },
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            items: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  name: { type: "STRING" },
                  category: { type: "STRING", enum: categories },
                  estimated_servings: { type: "INTEGER" },
                  confidence: { type: "NUMBER" },
                },
                required: ["name", "category", "estimated_servings", "confidence"],
              },
            },
          },
          required: ["items"],
        },
      },
    });

    const parsed: unknown = JSON.parse(result.text ?? "");
    if (!isRecord(parsed) || !Array.isArray(parsed.items) || parsed.items.length === 0) {
      return fallback(typedHygiene, typedStorage, hoursSinceCooked);
    }
    const dishes: DishInput[] = parsed.items.flatMap((item) => {
      if (
        !isRecord(item) ||
        typeof item.name !== "string" ||
        typeof item.category !== "string" ||
        !categories.includes(item.category as DishCategory) ||
        !Number.isInteger(item.estimated_servings) ||
        (item.estimated_servings as number) < 0 ||
        typeof item.confidence !== "number" ||
        !Number.isFinite(item.confidence)
      ) {
        return [];
      }
      return [
        {
          name: item.name.trim(),
          category: item.category as DishCategory,
          estimated_servings: item.estimated_servings as number,
          ai_confidence: Math.max(0, Math.min(1, item.confidence)),
          source: "ai_detected",
        },
      ];
    });
    if (dishes.length === 0) return fallback(typedHygiene, typedStorage, hoursSinceCooked);

    return NextResponse.json({
      ...evaluateFoodSafety({
        dishes,
        hoursSinceCooked,
        storageType: typedStorage,
        hygiene: typedHygiene,
      }),
      fallback_used: false,
      needs_manual_review: false,
    });
  } catch (error) {
    console.error("POST /api/analyze-food Gemini request failed", error);
    return fallback(typedHygiene, typedStorage, hoursSinceCooked);
  }
}
