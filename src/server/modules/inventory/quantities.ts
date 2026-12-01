import { z } from "zod";

export const stockUnits = z.number().int().min(0).max(1_000_000_000);
