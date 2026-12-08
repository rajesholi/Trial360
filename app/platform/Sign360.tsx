"use client";
// Sign360 inside the TMF360 study workspace (Part 36a). Sign360 is its own module (Part 37, D180): the screens live in
// app/sign360/SignViews.tsx; here they are scoped to the open study, so new requests are linked to it and the signed
// copy goes to its Document Intake.
import SignHome from "../sign360/SignViews";

export default function Sign360({ study, orgId, userId, canSend, canAdmin }: {
  study: { id: string; study_id: string }; orgId: string; userId: string; canSend: boolean; canAdmin: boolean;
}) {
  return <SignHome study={study} orgId={orgId} userId={userId} canSend={canSend} canAdmin={canAdmin} />;
}
