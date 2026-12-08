import { z } from "zod";

// Selection criteria of an oversight activity (OVS-02/03). Empty lists mean "any"; statuses default to Final (Approved).
export const criteriaSchema = z.object({
  zones: z.array(z.string().regex(/^\d{2}$/)).max(20).default([]),
  artifacts: z.array(z.string().trim().min(1).max(40)).max(200).default([]),
  levels: z.array(z.enum(["study", "country", "site"])).max(3).default([]),
  countries: z.array(z.string().uuid()).max(200).default([]),
  sites: z.array(z.string().uuid()).max(500).default([]),
  statuses: z.array(z.enum(["Draft", "Under Review", "Approved", "Rejected"])).max(4).default(["Approved"]),
}).strict();

export type Criteria = z.infer<typeof criteriaSchema>;

export const ANY_FINAL: Criteria = { zones: [], artifacts: [], levels: [], countries: [], sites: [], statuses: ["Approved"] };
