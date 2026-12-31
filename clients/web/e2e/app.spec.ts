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
  // An edit names an account only once the whole list is in: its last page.
  const accounts = page.waitForResponse(
    async (response) =>
      new URL(response.url()).pathname === "/api/accounts" &&
      response.request().method() === "GET" &&
      !((await response.json()) as { next_page_token?: string | null })
        .next_page_token,
  );
  await page.goto(url);
  await accounts;
}

/** Every entry of a collection, page after page (a page holds 100). */
async function listAll<T>(
  request: APIRequestContext,
  collection: string,
): Promise<T[]> {
  const entries: T[] = [];
  let pageToken: string | undefined;
  do {
    const response = await request.get(`/api/${collection}`, {
      headers: auth,
      params: pageToken ? { page_token: pageToken } : {},
    });
    const body = (await response.json()) as Record<string, unknown> & {
      next_page_token?: string | null;
    };
    const key = Object.keys(body).find((k) => Array.isArray(body[k]));
    entries.push(...((key ? body[key] : []) as T[]));
    pageToken = body.next_page_token ?? undefined;
  } while (pageToken);
  return entries;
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

  await expect(page.getByRole("heading", { name: "Ledger" })).toBeVisible();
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
    const balance_assertions = await listAll<{
      assertion_date: string;
      amount: { amount: string; symbol: string };
    }>(request, "balanceAssertions");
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

  const accounts = await listAll<{ account_name: string }>(request, "accounts");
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

/** Two accounts of this run under `group`, the bank and an expense. */
async function accountsOf(request: APIRequestContext, group: string) {
  await post(request, "/commodities", { symbol: "CHF" });
  const account = (name: string) =>
    post(request, "/accounts", {
      account_name: `${group}:${name}`,
      effective_start_date: "2000-01-01",
    });
  return {
    bank: await account("Bank"),
    food: await account("Food"),
    home: await account("Home"),
  };
}

function spend(
  request: APIRequestContext,
  from: { name: string } | null,
  to: { name: string } | null,
  payee: string,
  date: string,
) {
  return post(request, "/transactions", {
    transaction_date: date,
    payee,
    postings: [
      { account: from?.name, units: { amount: "-3.00", symbol: "CHF" } },
      { account: to?.name, units: { amount: "3.00", symbol: "CHF" } },
    ],
  });
}

test("scrolling to the end of the journal loads the next page", async ({
  page,
  request,
}) => {
  const group = `Assets:E2E${run}:Paged`;
  const { bank, food } = await accountsOf(request, group);
  for (let i = 0; i < 110; i++) {
    const day = new Date(Date.UTC(2090, 0, 1 + i)).toISOString().slice(0, 10);
    await spend(request, bank, food, `Paged ${String(i)} ${run}`, day);
  }
  await connect(page, `/?account_name=${group}`);
  await expect(page.getByText("100+ transactions")).toBeVisible();

  await page.getByRole("grid", { name: "Transactions" }).evaluate((grid) => {
    grid.scrollTop = grid.scrollHeight;
  });

  await expect(page.getByText("110 transactions")).toBeVisible();
});

test("after an edit in its dialog, scrolling still loads the next page", async ({
  page,
  request,
}) => {
  const group = `Assets:E2E${run}:Edited`;
  const { bank, food } = await accountsOf(request, group);
  for (let i = 0; i < 110; i++) {
    const day = new Date(Date.UTC(2094, 0, 1 + i)).toISOString().slice(0, 10);
    await spend(request, bank, food, `Edited ${String(i)} ${run}`, day);
  }
  await connect(page, `/?account_name=${group}`);
  await expect(page.getByText("100+ transactions")).toBeVisible();
  const grid = page.getByRole("grid", { name: "Transactions" });

  await grid
    .getByRole("row", { name: new RegExp(`Edited 109 ${run}`) })
    .hover();
  await grid
    .getByRole("row", { name: new RegExp(`Edited 109 ${run}`) })
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Payee").fill(`Renamed ${run}`);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await grid.evaluate((g) => {
    g.scrollTop = g.scrollHeight;
  });

  await expect(page.getByText("110 transactions")).toBeVisible();
});

test("a picked account shows at once, even behind another save", async ({
  page,
  request,
}) => {
  const group = `Expenses:E2E${run}:Picked`;
  const { bank, food } = await accountsOf(request, group);
  await spend(request, bank, food, `First ${run}`, "2091-01-02");
  await spend(request, bank, food, `Second ${run}`, "2091-01-01");
  // Each save takes its time.
  await page.route("**/api/transactions/*", async (route) => {
    if (route.request().method() === "PATCH") {
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    await route.continue();
  });
  await connect(page, `/?account_name=${group}`);
  const grid = page.getByRole("grid", { name: "Transactions" });
  const pick = async (payee: string, account: string) => {
    const row = grid.getByRole("row", { name: payee }).locator("~ [role=row]");
    await row.getByText(`${group}:Food`, { exact: true }).first().click();
    await page.getByLabel("Edit account").fill(`${group}:${account}`);
    await page.keyboard.press("Enter");
  };

  await expect(grid.getByText(`Second ${run}`)).toBeVisible();
  await pick(`First ${run}`, "Home");
  // The first save is still on its way: the second edit shows anyway.
  await pick(`Second ${run}`, "Home");

  await expect(grid.getByText(`${group}:Home`, { exact: true })).toHaveCount(
    2,
    { timeout: 1000 },
  );
});

test("an entry edited out of a filtered list shows a new edit at once", async ({
  page,
  request,
}) => {
  const group = `Expenses:E2E${run}:Again`;
  const { bank, food } = await accountsOf(request, group);
  const created = await spend(
    request,
    bank,
    food,
    `Again ${run}`,
    "2093-01-01",
  );
  await connect(page, `/?account_name=${encodeURIComponent(`${group}:Food`)}`);
  const grid = page.getByRole("grid", { name: "Transactions" });
  const pick = async (from: string, to: string) => {
    await grid.getByText(`${group}:${from}`, { exact: true }).click();
    await page.getByLabel("Edit account").fill(`${group}:${to}`);
    await page.keyboard.press("Enter");
  };
  const saved = async () => {
    const response = await request.get(`/api/${String(created?.name)}`, {
      headers: auth,
    });
    const body = (await response.json()) as {
      postings: { account_name: string }[];
    };
    return body.postings[1]?.account_name;
  };

  // Out of the filters: it stays in the list, as the server saved it.
  await pick("Food", "Home");
  await expect.poll(saved).toBe(`${group}:Home`);
  // Edited again, with the save on its way: the new account shows at once.
  await page.route("**/api/transactions/*", async (route) => {
    if (route.request().method() === "PATCH") {
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    await route.continue();
  });
  await pick("Home", "Bank");

  await expect(grid.getByText(`${group}:Bank`, { exact: true })).toHaveCount(
    2,
    { timeout: 1000 },
  );
});

test("an entry edited out of a filtered list stays, marked", async ({
  page,
  request,
}) => {
  const group = `Expenses:E2E${run}:Kept`;
  const { bank, food } = await accountsOf(request, group);
  const created = await spend(request, bank, food, `Kept ${run}`, "2092-01-01");
  // The doctor's issues show in the title line once it answers.
  const doctor = page.waitForResponse(/ledger:doctor/);
  await connect(page, `/?account_name=${encodeURIComponent(`${group}:Food`)}`);
  const grid = page.getByRole("grid", { name: "Transactions" });
  await expect(grid.getByText(`Kept ${run}`)).toBeVisible();
  await doctor;
  const top = async () => (await grid.boundingBox())?.y;
  const before = await top();

  await grid.getByText(`${group}:Food`, { exact: true }).click();
  await page.getByLabel("Edit account").fill(`${group}:Home`);
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => {
      const response = await request.get(`/api/${String(created?.name)}`, {
        headers: auth,
      });
      const body = (await response.json()) as {
        postings: { account_name: string }[];
      };
      return body.postings[1]?.account_name;
    })
    .toBe(`${group}:Home`);

  await expect(grid.getByText(`Kept ${run}`)).toBeVisible();
  await expect(grid.getByText("2092-01-01")).toHaveCSS("font-style", "italic");
  await expect(
    page.getByRole("status").filter({ hasText: /edited/ }),
  ).toContainText("1 entry edited");
  // The note shows in the title line: the list does not move.
  expect(await top()).toBe(before);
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
