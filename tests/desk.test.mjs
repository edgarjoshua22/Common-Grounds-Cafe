import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../src/pages/api/desk.ts";
import { openDb } from "../src/server/db.ts";
import { answer } from "../src/server/desk.ts";
import { setSoldOut } from "../src/server/orders.ts";

function database(t) {
  const db = openDb(":memory:");
  t.after(() => db.close());
  return db;
}

test("English and Taglish questions are grounded in the cafe and menu", (t) => {
  const db = database(t);
  const cases = [
    ["What are your opening hours?", /7:00 AM.*11:00 PM/],
    ["Anong oras kayo nagbubukas?", /7:00 AM/],
    ["Hanggang anong oras open kayo?", /11:00 PM/],
    ["Open ba kayo on Sundays?", /daily/i],
    ["Are you open now?", /7:00 AM.*11:00 PM/],
    ["Where are you located?", /Centtro Mall/],
    ["Saan po kayo banda?", /Centtro Mall/],
    ["Pahingi ng address", /E\. Lopez Avenue/],
    ["Magkano Common Latte?", /Hot.*129.*Iced grande.*139/],
    ["How much is an iced grande Americano?", /Iced grande.*110/],
    ["May Matcha Latte kayo?", /Matcha Latte.*139/],
    ["Do you have hot Common Latte?", /Hot.*129/],
    ["Pwede bang cold ang Cafe Latte?", /Iced grande.*129/],
    ["Anong iced drinks meron?", /Common Latte/],
    ["What can I order hot?", /Common Latte/],
    ["Ano ang best seller ninyo?", /Common Latte.*Matcha Latte/],
    ["What's your most popular drink?", /Common Latte/],
    ["May vegetarian options ba?", /Buko Pie Slice.*Kesong Puti Toast/],
    ["What can a vegetarian eat?", /Cinnamon Roll/],
    ["May gatas ba ang Common Latte?", /Common Latte.*milk/],
    ["Does the Tuna Overload Sandwich contain fish?", /Tuna Overload Sandwich.*fish/],
    ["May mani ba ang Nutella Latte?", /Nutella Latte.*nuts/],
    ["May dairy-free ba?", /kitchen handles milk, wheat, eggs, fish, soy and nuts/i],
    ["Can I bring my own coffee beans?", /bring your own beans/i],
    ["Pwede magdala ng sariling beans?", /bring your own beans/i],
    ["Tumatanggap kayo ng GCash?", /GCash and card/],
    ["Can I pay by card?", /GCash and card/],
    ["Do you accept credit cards?", /GCash and card/],
    ["Available pa ba ang Buko Coffee?", /Buko Coffee/],
    ["Can I reserve a table?", /no table bookings.*\/menu$/i],
    ["May table ba bukas sa Los Banos?", /no table bookings/i],
    ["What pastries do you have?", /Buko Pie Slice ₱110.*Cinnamon Roll ₱120/],
    ["How do I order?", /pickup|collect.*\/menu$/i],
    ["Pwede po ba mag order sa BGC?", /\/menu$/],
  ];
  for (const [question, expected] of cases) {
    const { reply, quick } = answer(db, question);
    assert.match(reply, expected, question);
    assert.ok(
      quick.every((choice) => typeof choice === "string"),
      question,
    );
  }
});

test("unknown questions get a plain fallback and useful next choices", (t) => {
  const { reply, quick } = answer(database(t), "Can you repair my laptop?");
  assert.match(reply, /not sure/i);
  assert.ok(!quick.some((choice) => /book|table/i.test(choice)));
});

test("allergy replies always mention the shared kitchen", (t) => {
  const db = database(t);
  for (const question of [
    "May gatas ba?",
    "Is the Americano milk-free?",
    "Any peanut allergy info for waffles?",
  ]) {
    assert.match(
      answer(db, question).reply,
      /kitchen handles milk, wheat, eggs, fish, soy and nuts/i,
    );
  }
});

test("sold-out answers reflect the live switch", (t) => {
  const db = database(t);
  setSoldOut(db, "los-banos", "common-latte", true);
  assert.match(answer(db, "May Common Latte pa ba sa Elbi?").reply, /Common Latte.*sold out/i);
  setSoldOut(db, "los-banos", "common-latte", false);
  assert.doesNotMatch(answer(db, "May Common Latte pa ba sa Elbi?").reply, /sold out/i);
});

test("desk HTTP route accepts JSON and validates text and fields", async () => {
  process.env.DATABASE_PATH = ":memory:";
  const post = (body) =>
    POST({
      request: new Request("http://localhost/api/desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
  const response = await post({ text: "Where are you located?" });
  assert.equal(response.status, 200);
  assert.match((await response.json()).reply, /Centtro Mall/);
  for (const body of [{ text: "x".repeat(301) }, { text: 100 }, { text: "Hi", session: null }]) {
    assert.equal((await post(body)).status, 400);
  }
});
