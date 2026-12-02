import { expect, type Page } from "@playwright/test";
import { futureDue } from "./helpers";

/**
 * Walks the portal's four-step booking wizard and sends it.
 *
 * The wizard does not open at all until a stakeholder is selected: one link
 * serves all of them and a request has to be raised for somebody. The Design
 * service is picked because the built-in form gives it three required
 * questions, which is what makes this exercise the gating between steps.
 */
export async function bookThroughPortal(page: Page, title: string, brief: string, departmentName?: string): Promise<Page> {
  // The form opens in a tab of its own; the board stays put behind it.
  const [form] = await Promise.all([page.context().waitForEvent("page"), page.getByTestId("portal-book-button").click()]);
  await expect(form.getByTestId("portal-book")).toBeVisible({ timeout: 20000 });
  // Signed in, the account answers the name and email; booking for a stakeholder brings the boxes back.
  const someoneElse = form.getByTestId("booking-not-you");
  await expect(form.getByTestId("booking-name").or(someoneElse)).toBeVisible({ timeout: 20000 });
  if (await someoneElse.isVisible()) await someoneElse.click();
  await form.getByTestId("booking-name").fill("Priya Nair");
  await form.getByTestId("booking-email").fill("priya@rmit.edu.vn");
  await form.getByTestId("booking-title").fill(title);
  // The form opens on the department the portal was showing; with everybody on show it asks.
  const department = form.getByTestId("booking-department");
  if (!(await department.getAttribute("data-department"))) {
    await department.click();
    const options = form.getByRole("option");
    await (departmentName ? options.filter({ hasText: departmentName }) : options).first().click();
  }
  // Urgency and a date are required on step one.
  await form.getByTestId("booking-priority").click();
  await form.getByTestId("booking-priority-high").click();
  await form.getByTestId("booking-due").fill(futureDue());
  await form.getByTestId("booking-service-design").click();
  // Work types are the ones the team switched on for the service (Form Editor,
  // v0.99); with none on, the form does not ask.
  const print = form.getByTestId("booking-sub-print");
  if (await print.count()) await print.click();
  await form.getByTestId("booking-next").click();

  await expect(form.getByTestId("booking-step-brief")).toBeVisible();
  await form.getByTestId("booking-answer-design-what").fill(brief);
  await form.getByTestId("booking-answer-design-specs").fill("A1 portrait for print.");
  await form.getByTestId("booking-answer-design-copy-yes-final-and-approved").click();
  await form.getByTestId("booking-next").click();

  await expect(form.getByTestId("booking-step-assets")).toBeVisible();
  await form.getByTestId("booking-skip-assets").click();
  await expect(form.getByTestId("booking-step-review")).toBeVisible();
  await form.getByTestId("booking-submit").click();
  // The receipt stays on screen with its ticket and somewhere to go.
  await expect(form.getByTestId("booking-receipt")).toBeVisible({ timeout: 20000 });
  await expect(form.getByTestId("portal-view-request")).toBeVisible();
  return form;
}
