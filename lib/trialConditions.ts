// TrialFinder condition pages (/trials/[condition]): the conditions that get their own page, so search engines
// can find "asthma clinical trials" and similar. `term` is what TrialFinder sends to ClinicalTrials.gov, so a
// page's numbers match what its "see all" link shows.

export type TrialCondition = { slug: string; name: string; term: string; group: string };

export const CONDITION_GROUPS = [
  "Cancer",
  "Heart and blood vessels",
  "Brain and nerves",
  "Mental health",
  "Diabetes and weight",
  "Lungs and breathing",
  "Immune system, joints and skin",
  "Kidneys and digestion",
  "Infections and blood disorders",
] as const;

export const TRIAL_CONDITIONS: TrialCondition[] = [
  { slug: "breast-cancer", name: "Breast cancer", term: "Breast Cancer", group: "Cancer" },
  { slug: "lung-cancer", name: "Lung cancer", term: "Lung Cancer", group: "Cancer" },
  { slug: "prostate-cancer", name: "Prostate cancer", term: "Prostate Cancer", group: "Cancer" },
  { slug: "colorectal-cancer", name: "Colorectal cancer", term: "Colorectal Cancer", group: "Cancer" },
  { slug: "pancreatic-cancer", name: "Pancreatic cancer", term: "Pancreatic Cancer", group: "Cancer" },
  { slug: "ovarian-cancer", name: "Ovarian cancer", term: "Ovarian Cancer", group: "Cancer" },
  { slug: "leukemia", name: "Leukemia", term: "Leukemia", group: "Cancer" },
  { slug: "lymphoma", name: "Lymphoma", term: "Lymphoma", group: "Cancer" },
  { slug: "multiple-myeloma", name: "Multiple myeloma", term: "Multiple Myeloma", group: "Cancer" },
  { slug: "melanoma", name: "Melanoma", term: "Melanoma", group: "Cancer" },
  { slug: "heart-failure", name: "Heart failure", term: "Heart Failure", group: "Heart and blood vessels" },
  { slug: "high-blood-pressure", name: "High blood pressure", term: "Hypertension", group: "Heart and blood vessels" },
  { slug: "stroke", name: "Stroke", term: "Stroke", group: "Heart and blood vessels" },
  { slug: "atrial-fibrillation", name: "Atrial fibrillation", term: "Atrial Fibrillation", group: "Heart and blood vessels" },
  { slug: "alzheimers-disease", name: "Alzheimer's disease", term: "Alzheimer Disease", group: "Brain and nerves" },
  { slug: "parkinsons-disease", name: "Parkinson's disease", term: "Parkinson Disease", group: "Brain and nerves" },
  { slug: "multiple-sclerosis", name: "Multiple sclerosis", term: "Multiple Sclerosis", group: "Brain and nerves" },
  { slug: "epilepsy", name: "Epilepsy", term: "Epilepsy", group: "Brain and nerves" },
  { slug: "migraine", name: "Migraine", term: "Migraine", group: "Brain and nerves" },
  { slug: "depression", name: "Depression", term: "Depression", group: "Mental health" },
  { slug: "anxiety", name: "Anxiety", term: "Anxiety", group: "Mental health" },
  { slug: "schizophrenia", name: "Schizophrenia", term: "Schizophrenia", group: "Mental health" },
  { slug: "bipolar-disorder", name: "Bipolar disorder", term: "Bipolar Disorder", group: "Mental health" },
  { slug: "autism", name: "Autism", term: "Autism", group: "Mental health" },
  { slug: "type-2-diabetes", name: "Type 2 diabetes", term: "Type 2 Diabetes", group: "Diabetes and weight" },
  { slug: "type-1-diabetes", name: "Type 1 diabetes", term: "Type 1 Diabetes", group: "Diabetes and weight" },
  { slug: "obesity", name: "Obesity", term: "Obesity", group: "Diabetes and weight" },
  { slug: "asthma", name: "Asthma", term: "Asthma", group: "Lungs and breathing" },
  { slug: "copd", name: "COPD", term: "COPD", group: "Lungs and breathing" },
  { slug: "long-covid", name: "Long COVID", term: "Long COVID", group: "Lungs and breathing" },
  { slug: "rheumatoid-arthritis", name: "Rheumatoid arthritis", term: "Rheumatoid Arthritis", group: "Immune system, joints and skin" },
  { slug: "osteoarthritis", name: "Osteoarthritis", term: "Osteoarthritis", group: "Immune system, joints and skin" },
  { slug: "lupus", name: "Lupus", term: "Lupus", group: "Immune system, joints and skin" },
  { slug: "psoriasis", name: "Psoriasis", term: "Psoriasis", group: "Immune system, joints and skin" },
  { slug: "atopic-dermatitis", name: "Atopic dermatitis (eczema)", term: "Atopic Dermatitis", group: "Immune system, joints and skin" },
  { slug: "chronic-kidney-disease", name: "Chronic kidney disease", term: "Chronic Kidney Disease", group: "Kidneys and digestion" },
  { slug: "crohns-disease", name: "Crohn's disease", term: "Crohn Disease", group: "Kidneys and digestion" },
  { slug: "ulcerative-colitis", name: "Ulcerative colitis", term: "Ulcerative Colitis", group: "Kidneys and digestion" },
  { slug: "hiv", name: "HIV", term: "HIV", group: "Infections and blood disorders" },
  { slug: "sickle-cell-disease", name: "Sickle cell disease", term: "Sickle Cell Disease", group: "Infections and blood disorders" },
];

export function conditionBySlug(slug: string): TrialCondition | undefined {
  return TRIAL_CONDITIONS.find((c) => c.slug === slug);
}

/** TrialFinder link for a search, so every number on a condition page opens the full results. */
export function trialFinderUrl(q: string, loc?: string): string {
  const u = new URLSearchParams({ q });
  if (loc) u.set("loc", loc);
  return `/trialfinder360.html?${u}`;
}
