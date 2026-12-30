import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { addAccount } from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

/** The texts of a line, inputs (by their value or placeholder) and text
 * spans, with their font size and line height and their box's top and
 * height. Text placed by the same numbers rounds to the same pixels: one
 * size, line and box make one baseline, wherever the line lands (as a
 * screenshot's pixels confirm). */
function texts(line: Element) {
  const found: { text: string; size: string; box: string }[] = [];
  const walk = (el: Element) => {
    if (el instanceof HTMLButtonElement) return;
    if (el instanceof HTMLInputElement) {
      const r = el.getBoundingClientRect();
      found.push({
        text: el.value || el.placeholder,
        size: `${getComputedStyle(el).fontSize}/${getComputedStyle(el).lineHeight}`,
        box: `${String(r.top)}+${String(r.height)}`,
      });
      return;
    }
    const own = [...el.childNodes].some(
      (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
    );
    if (own) {
      // Its box: text, like a field's, is centered in it.
      const r = el.getBoundingClientRect();
      found.push({
        text: el.textContent,
        size: `${getComputedStyle(el).fontSize}/${getComputedStyle(el).lineHeight}`,
        box: `${String(r.top)}+${String(r.height)}`,
      });
      return;
    }
    [...el.children].forEach(walk);
  };
  walk(line);
  return found;
}

/** The texts of the line off its first one's size or box: none, when the
 * line is aligned. */
function misaligned(line: Element | null | undefined) {
  if (!line) throw new Error("no line");
  const [first, ...rest] = texts(line);
  if (!first || rest.length === 0) return ["fewer than two texts"];
  return rest
    .filter((t) => t.size !== first.size || t.box !== first.box)
    .map(
      (t) =>
        `${t.text}: ${t.size} in ${t.box}, not ${first.size} in ${first.box}`,
    );
}

const lineOf = (input: Element | null) => input?.closest("[data-line]");

/** The inputs whose placeholder is cut off by their own width. */
function cutPlaceholders(dialog: Element) {
  const canvas = document.createElement("canvas").getContext("2d");
  if (!canvas) throw new Error("no canvas");
  return [...dialog.querySelectorAll("input")]
    .filter((input) => !input.value && input.placeholder)
    .filter((input) => {
      const style = getComputedStyle(input);
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      // The box less its borders and padding (an input's clientWidth
      // already leaves the padding out in Chrome).
      const room = [
        style.borderLeftWidth,
        style.paddingLeft,
        style.paddingRight,
        style.borderRightWidth,
      ].reduce((left, px) => left - parseFloat(px), input.offsetWidth);
      return canvas.measureText(input.placeholder).width > room;
    })
    .map((input) => input.placeholder);
}

describe("Entry dialog lines", () => {
  test("every placeholder fits its field, with no default currency", async () => {
    addAccount("Assets:Bank");
    const screen = await renderApp();
    await screen.getByRole("button", { name: "New", exact: true }).click();
    const transaction = screen.getByRole("dialog", { name: "New transaction" });
    expect(cutPlaceholders(transaction.element())).toEqual([]);

    await screen.getByRole("button", { name: "Balance" }).click();
    const balance = screen.getByRole("dialog", { name: "New balance" });
    expect(cutPlaceholders(balance.element())).toEqual([]);
  });

  test("a posting's texts share one size and baseline", async () => {
    addAccount("Assets:Bank");
    const screen = await renderApp();
    await screen.getByRole("button", { name: "New", exact: true }).click();
    const dialog = screen.getByRole("dialog", { name: "New transaction" });
    await dialog.getByLabelText("Posting 1 account").fill("Assets:Bank");
    await dialog.getByLabelText("Posting 1 amount").fill("-12.50");
    await userEvent.keyboard("{Tab}");

    expect(
      misaligned(lineOf(dialog.getByLabelText("Posting 1 amount").element())),
    ).toEqual([]);
    // The empty line, all placeholders.
    expect(
      misaligned(lineOf(dialog.getByLabelText("Posting 2 amount").element())),
    ).toEqual([]);
    // The server's remainder, read-only text laid out like the fields.
    await expect.element(dialog.getByText("Unassigned")).toBeVisible();
    expect(
      misaligned(lineOf(dialog.getByText("Unassigned").element())),
    ).toEqual([]);
  });

  test("a balance's line reads like a posting's", async () => {
    const screen = await renderApp();
    await screen.getByRole("button", { name: "New", exact: true }).click();
    await screen.getByRole("button", { name: "Balance" }).click();
    const dialog = screen.getByRole("dialog", { name: "New balance" });

    expect(
      misaligned(lineOf(dialog.getByLabelText("Amount").element())),
    ).toEqual([]);
  });

  test("an account's date lines read like a posting's", async () => {
    addAccount("Expenses:Food");
    const screen = await renderApp({ url: "/accounts" });
    await screen
      .getByRole("button", { name: "Edit account Expenses:Food" })
      .click();
    const dialog = screen.getByRole("dialog", { name: "Edit account" });

    expect(
      misaligned(lineOf(dialog.getByLabelText("Opens on").element())),
    ).toEqual([]);
    expect(
      misaligned(lineOf(dialog.getByLabelText("Closes on").element())),
    ).toEqual([]);
  });
});
