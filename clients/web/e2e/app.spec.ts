import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from "@playwright/test";

/** The stack's token; the default matches docker/compose/.env.example. */
const TOKEN = process.env.E2E_API_TOKEN ?? "change-me-to-a-long-random-token";
const auth = { Authorization: `Bearer ${TOKEN}` };
// Runs share one database: names are unique per run.
const run = String(Date.now());

async function post(request: APIRequestContext, path: string, data: object) {
  const response = await request.post(`/api${path}`, { headers: auth, data });
  if (response.status() === 409) return null; // already there
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as { name: string; etag?: string };
}

async function seedTransaction(
  request: APIRequestContext,
  payee: string,
  // Far in the future by default, so it is first in the journal.
  date = "2099-01-01",
) {
  await post(request, "/commodities", { symbol: "CHF" });
  const account = (name: string) =>
    post(request, "/accounts", {
      account_name: name,
      effective_start_date: "2000-01-01",
    });
  // Accounts of their own (per date), so each seed creates its accounts.
  const bank = await account(`Assets:E2E${run}:Bank${date.slice(0, 4)}`);
  const food = await account(`Expenses:E2E${run}:Food${date.slice(0, 4)}`);
  return post(request, "/transactions", {
    transaction_date: date,
    payee,
    postings: [
      { account: bank?.name, units: { amount: "-12.50", symbol: "CHF" } },
      { account: food?.name, units: { amount: "12.50", symbol: "CHF" } },
    ],
  });
}

// Any browser error fails the test, e.g. a script or style blocked by the CSP.
let errors: string[] = [];

/** Opens the app at `url` in a browser already connected, with CHF as
 * its default currency (both set in the settings). */
async function connect(page: Page, url = "/") {
  await page.addInitScript((token) => {
    localStorage.setItem("family-ledger.api-token", token);
    localStorage.setItem("family-ledger.default-currency", "CHF");
  }, TOKEN);
  await page.goto(url);
}

test.beforeEach(({ page }) => {
  errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    // A 400 is the server refusing input (a draft's preview, say), which the
    // app shows; the browser logs it as an error too.
    const refused = /status of 400\b/.test(message.text());
    if (message.type() === "error" && !refused) errors.push(message.text());
  });
});

test.afterEach(() => {
  expect(errors).toEqual([]);
});

test("connecting with the API token opens the journal", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveURL(/\/settings$/);
  await page.getByLabel("API token").fill(TOKEN);
  await page.getByRole("button", { name: "Connect" }).click();

  await expect(
    page.getByRole("heading", { name: "Transactions" }),
  ).toBeVisible();
});

test("an edit in the journal is saved to the ledger", async ({
  page,
  request,
}) => {
  const created = await seedTransaction(request, `Coop ${run}`);
  await connect(page);

  await page.getByText(`Coop ${run}`, { exact: true }).click();
  await page.getByLabel("Edit payee").fill(`Migros ${run}`);
  await page.keyboard.press("Enter");

  await expect
    .poll(async () => {
      const response = await request.get(`/api/${String(created?.name)}`, {
        headers: auth,
      });
      return ((await response.json()) as { payee: string }).payee;
    })
    .toBe(`Migros ${run}`);
});

test("the edit dialog previews the server's remainder and saves", async ({
  page,
  request,
}) => {
  const created = await seedTransaction(request, `Dialog ${run}`, "2098-01-01");
  await connect(page);

  await page
    .getByRole("row", { name: `Dialog ${run}` })
    .getByRole("button", { name: "Edit" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Edit transaction" });
  await dialog.getByLabel("Posting 2 amount").fill("10.25");
  await expect(dialog.getByRole("status", { name: "Remainder" })).toContainText(
    /Unassigned\s+2\.25\s+CHF/,
  );
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  const response = await request.get(`/api/${String(created?.name)}`, {
    headers: auth,
  });
  const saved = (await response.json()) as {
    postings: { account: string | null; units: { amount: string } }[];
  };
  expect(
    saved.postings.map((p) => [p.account === null, p.units.amount]),
  ).toEqual([
    [false, "-12.50"],
    [false, "10.25"],
    [true, "2.25"],
  ]);
});

test("a new transaction is previewed and created on the server", async ({
  page,
  request,
}) => {
  // Its accounts, made by seeding another transaction on the same date.
  await seedTransaction(request, `Seed ${run}`, "2097-01-01");
  await connect(page);

  await page.getByRole("button", { name: "New", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New transaction" });
  await dialog.getByLabel("Date").fill("2097-01-01");
  await dialog.getByLabel("Payee").fill(`Bakery ${run}`);
  await dialog
    .getByLabel("Posting 1 account")
    .fill(`Assets:E2E${run}:Bank2097`);
  await dialog.getByLabel("Posting 1 amount").fill("-3.20");
  await dialog
    .getByLabel("Posting 2 account")
    .fill(`Expenses:E2E${run}:Food2097`);
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("status", { name: "Remainder" })).toContainText(
    "Balanced",
  );
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toBeHidden();

  const response = await request.get("/api/transactions", {
    headers: auth,
    params: {
      filter: `transaction_date = 2097-01-01 AND postings.account_name:"Assets:E2E${run}"`,
    },
  });
  const { transactions } = (await response.json()) as {
    transactions: {
      payee: string;
      postings: { units: { amount: string } }[];
    }[];
  };
  expect(
    transactions
      .filter((t) => t.payee === `Bakery ${run}`)
      .map((t) => t.postings.map((p) => p.units.amount)),
  ).toEqual([["-3.20", "3.20"]]);
});

test("a balance is created, edited and deleted on the server", async ({
  page,
  request,
}) => {
  await seedTransaction(request, `Seed ${run}`, "2096-01-01");
  const account = `Assets:E2E${run}:Bank2096`;
  const balances = async () => {
    const response = await request.get("/api/balanceAssertions", {
      headers: auth,
      params: { page_size: 1000 },
    });
    const { balance_assertions } = (await response.json()) as {
      balance_assertions: {
        assertion_date: string;
        amount: { amount: string; symbol: string };
      }[];
    };
    return balance_assertions
      .filter((b) => b.assertion_date === "2096-01-02")
      .map((b) => b.amount);
  };
  await connect(page);

  await page.getByRole("button", { name: "New", exact: true }).click();
  await page
    .getByRole("group", { name: "Kind of entry" })
    .getByRole("button", { name: "Balance" })
    .click();
  const created = page.getByRole("dialog", { name: "New balance" });
  await created.getByLabel("Account").fill(account);
  await created.getByLabel("Date").fill("2096-01-02");
  await created.getByLabel("Amount").fill("-12.50");
  await created.getByRole("button", { name: "Create" }).click();
  await expect(created).toBeHidden();
  expect(await balances()).toEqual([
    { amount: expect.stringMatching(/^-12\.50?$/), symbol: "CHF" },
  ]);

  await page.getByLabel("Account", { exact: true }).fill(account);
  await page
    .getByRole("button", { name: `Edit balance of ${account}` })
    .click();
  const edited = page.getByRole("dialog", { name: "Edit balance" });
  await edited.getByLabel("Amount").fill("-10");
  await edited.getByRole("button", { name: "Save" }).click();
  await expect(edited).toBeHidden();
  expect(await balances()).toEqual([
    { amount: expect.stringMatching(/^-10(\.0+)?$/), symbol: "CHF" },
  ]);

  await page
    .getByRole("button", { name: `Edit balance of ${account}` })
    .click();
  await edited.getByRole("button", { name: "Delete" }).click();
  await edited.getByRole("button", { name: "Delete balance" }).click();
  await expect(edited).toBeHidden();
  expect(await balances()).toEqual([]);
});

test("an account is created and closed on the server", async ({
  page,
  request,
}) => {
  const name = `Assets:E2E${run}:Wallet`;
  await connect(page, "/accounts");

  await page.getByRole("button", { name: "New", exact: true }).click();
  const created = page.getByRole("dialog", { name: "New account" });
  await created.getByLabel("Account").fill(name);
  await created.getByLabel("Opens on").fill("2096-01-01");
  await created.getByRole("button", { name: "Create" }).click();
  await expect(created).toBeHidden();

  await page.getByRole("button", { name: `Edit account ${name}` }).click();
  const edited = page.getByRole("dialog", { name: "Edit account" });
  await edited.getByLabel("Closes on").fill("2096-12-31");
  await edited.getByRole("button", { name: "Save" }).click();
  await expect(edited).toBeHidden();

  const response = await request.get("/api/accounts", {
    headers: auth,
    params: { page_size: 1000 },
  });
  const { accounts } = (await response.json()) as {
    accounts: { account_name: string }[];
  };
  expect(accounts.find((a) => a.account_name === name)).toMatchObject({
    effective_start_date: "2096-01-01",
    effective_end_date: "2096-12-31",
  });
});

test("a year button shows that year's transactions only", async ({
  page,
  request,
}) => {
  const year = new Date().getFullYear() - 1;
  await seedTransaction(
    request,
    `In ${String(year)} ${run}`,
    `${String(year)}-06-01`,
  );
  await seedTransaction(
    request,
    `In ${String(year - 1)} ${run}`,
    `${String(year - 1)}-06-01`,
  );
  await connect(page, `/?account_name=Assets:E2E${run}`);
  await expect(page.getByText(`In ${String(year - 1)} ${run}`)).toBeVisible();

  await page.getByRole("button", { name: String(year), exact: true }).click();

  await expect(page.getByText(`In ${String(year)} ${run}`)).toBeVisible();
  await expect(page.getByText(`In ${String(year - 1)} ${run}`)).toBeHidden();
});

test("deep links load the app", async ({ page }) => {
  const response = await page.goto("/settings?from=link");

  expect(response?.status()).toBe(200);
  await expect(page.getByLabel("API token")).toBeVisible();
});

test("the app is served with security and caching headers", async ({
  request,
}) => {
  const index = await request.get("/");
  const headers = index.headers();
  expect(headers["content-security-policy"]).toContain("default-src 'self'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["cache-control"]).toBe("no-cache");

  const script = /src="(\/assets\/[^"]+\.js)"/.exec(await index.text())?.[1];
  const asset = await request.get(String(script));
  expect(asset.headers()["cache-control"]).toContain("immutable");
});

test("the API is reachable through the web server", async ({ request }) => {
  const unauthenticated = await request.get("/api/accounts");
  expect(unauthenticated.status()).toBe(401);

  const accounts = await request.get("/api/accounts?page_size=1", {
    headers: auth,
  });
  expect(accounts.ok()).toBe(true);
});
