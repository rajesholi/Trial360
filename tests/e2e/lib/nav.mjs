// Part 34 (docs/part34-plan.md D157): open a TMF360 page by its old sidebar label. Pages now live at platform level
// (Studies, Administration), inside a study (grouped links with tabs) or in the header menus; this finds the way.
const sidebar = (page) => page.locator("aside").first();

// Old label → where it lives now. level: "platform" | "study" | "header".
const ROUTES = {
  "Studies": { level: "platform", link: "Studies" },
  "Portfolio": { level: "platform", link: "Studies", tab: "Portfolio" },
  "User management": { level: "platform", link: "User management" },
  "TMF Configuration": { level: "platform", link: "TMF Configuration" },
  "AI assistance": { level: "platform", link: "TMF Configuration", tab: "AI assistance" },
  "Bulk import": { level: "platform", link: "Bulk import" },
  "Releases & validation": { level: "platform", link: "Releases & validation" },
  "Organisation audit trail": { level: "platform", link: "Audit trail" },
  "Dashboard": { level: "study", link: "Dashboard" },
  "TMF Health & Readiness": { level: "study", link: "TMF Health & Readiness" },
  "TMF Navigator": { level: "study", link: "TMF Navigator" },
  "Study Story": { level: "study", link: "TMF Navigator", tab: "Study Story" },
  "Artifact browser": { level: "study", link: "TMF Navigator", tab: "Artifact browser" },
  "Documents": { level: "study", link: "Documents" },
  "Document Intake": { level: "study", link: "Document Intake" },
  "Study Tasks": { level: "study", link: "Study Tasks" },
  "Sign360": { level: "study", link: "Sign360" },
  "Gap analysis": { level: "study", link: "Gap analysis" },
  "Quality checks": { level: "study", link: "Quality checks" },
  "TMF Auditor": { level: "study", link: "Quality checks", tab: "TMF Auditor" },
  "Risk & oversight": { level: "study", link: "Risk & oversight" },
  "Amendment tracker": { level: "study", link: "Risk & oversight", tab: "Amendment tracker" },
  "Inspection Mode": { level: "study", link: "Inspection Mode" },
  "Readiness checklists": { level: "study", link: "TMF Health & Readiness", tab: "Readiness checklists" },
  "Audit trail": { level: "study", link: "Audit trail" },
  "Reports & exports": { level: "study", link: "Reports & exports" },
  "Report builder": { level: "study", link: "Reports & exports", tab: "Report builder" },
  "Report": { level: "study", link: "Reports & exports", tab: "Report" },
  "Archive & retention": { level: "study", link: "Archive" },
  "Archived": { level: "study", link: "Archive", tab: "Archived" },
  "Recycle Bin": { level: "study", link: "Archive", tab: "Recycle Bin" },
  "Countries & sites": { level: "study", link: "Study setup" },
  "Study lifecycle": { level: "study", link: "Study setup", tab: "Lifecycle" },
  "Study TMF configuration": { level: "study", link: "Study setup", tab: "TMF configuration" },
  "Study members": { level: "study", link: "Access" },
  "CRO & site access": { level: "study", link: "Access", tab: "CRO & site access" },
  "Migration & import": { level: "study", link: "Migration & import" },
  "Messages": { level: "header", button: "Messages" },
  "Queries": { level: "header", button: "Queries" },
  "My profile": { level: "header", menu: "Your account", item: "My profile" },
  "My activity": { level: "header", menu: "Your account", item: "My activity" },
  "Tracker": { level: "header", menu: "Your account", item: "Notifications" },
  "Notifications": { level: "header", menu: "Your account", item: "Notifications" },
  "Ticket": { level: "header", menu: "Help", item: "Support ticket" },
};

const exactText = (s) => new RegExp(`^\\s*${s.replace(/[.*+?^${}()|[\]\\&]/g, "\\$&")}\\s*$`);

async function inStudy(page) {
  return (await page.getByRole("button", { name: "All studies" }).count()) > 0;
}

export async function openPanel(page, label) {
  const r = ROUTES[label];
  if (!r) throw new Error(`openPanel: unknown page "${label}"`);
  // Wait until the app has placed the user (inside a study, or on Studies) before deciding where to go.
  await page.getByRole("button", { name: "All studies" }).or(sidebar(page).getByText("Studies", { exact: true })).first().waitFor({ timeout: 90000 });
  if (r.level === "header") {
    if (r.button) await page.getByRole("button", { name: r.button, exact: true }).click();
    else {
      await page.getByRole("button", { name: r.menu }).click();
      await page.getByRole("menuitem", { name: r.item }).click();
    }
  } else {
    const study = await inStudy(page);
    if (r.level === "platform" && study) {
      await page.getByRole("button", { name: "All studies" }).click();
      await page.waitForTimeout(800);
    } else if (r.level === "study" && !study) {
      // From the Studies page: back into the study that was last open (or the only one).
      await sidebar(page).locator("button").filter({ hasText: exactText("Studies") }).first().click();
      await page.getByRole("button", { name: /^Continue / }).first().click({ timeout: 15000 }).catch(async (e) => {
        await page.screenshot({ path: "test-screenshots/e2e/opanel-fail.png" }).catch(() => {});
        throw new Error(`openPanel("${label}"): no study to continue. URL ${page.url()} · ${(await page.locator("main").innerText()).slice(0, 300).replace(/\s+/g, " ")} · ${e.message.split("\n")[0]}`);
      });
      await page.waitForTimeout(1500);
    }
    // Match the visible text: an icon font glyph can be part of a button's accessible name.
    await sidebar(page).locator("button").filter({ hasText: exactText(r.link) }).first().click();
    if (r.tab) {
      await page.waitForTimeout(500);
      await page.getByRole("tab", { name: r.tab, exact: true }).click();
    }
  }
  await page.waitForTimeout(800);
}
