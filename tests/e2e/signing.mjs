// Part 32e: the first signature of a browser session opens "Confirm your identity to sign" (user ID, password and,
// the first time, the e-signature statement). E2E scripts that sign register this handler once; Playwright answers
// the dialog whenever it appears, through the real UI.
export async function answerSigningIdentity(page, email, password) {
  const dlg = page.getByRole("dialog", { name: "Confirm your identity to sign" });
  await page.addLocatorHandler(dlg, async () => {
    const statement = dlg.getByRole("checkbox", { name: "Accept the electronic signature statement" });
    if (await statement.count()) await statement.check();
    await dlg.getByLabel("User ID").fill(email);
    await dlg.getByLabel("Signing password").fill(password);
    await dlg.getByRole("button", { name: "Confirm and sign" }).click();
    await dlg.waitFor({ state: "detached", timeout: 30000 });
  });
}
