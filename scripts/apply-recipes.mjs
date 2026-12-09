// 엄마한테 받아 적은 레시피(JSON)를 DB 에 넣는다.
// 사용법: node scripts/apply-recipes.mjs scripts/data/<파일>.json
//   FIREBASE_SERVICE_ACCOUNT 가 있으면 Firestore, 없으면 로컬 .data/recipes.json
// 이미 내용이 적힌 레시피는 덮어쓰지 않고 건너뛴다. 사진·순서·만든 날짜는 그대로 둔다.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const CATEGORIES = ["guk", "jjigae", "yori", "banchan"];
const input = JSON.parse(readFileSync(process.argv[2], "utf8"));
const hasContent = (r) => r && (r.ingredients?.length > 0 || r.cookSteps?.length > 0);

async function openStore() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    const { initializeApp, cert } = await import("firebase-admin/app");
    const { getFirestore } = await import("firebase-admin/firestore");
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT.trim();
    initializeApp({ credential: cert(JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"))) });
    const db = getFirestore();
    db.settings({ ignoreUndefinedProperties: true });
    const col = db.collection("recipes");
    return {
      where: "Firestore",
      list: async () => (await col.get()).docs.map((d) => d.data()),
      put: (r) => col.doc(r.id).set(r),
    };
  }
  const file = path.join(".data", "recipes.json");
  let all = {};
  try {
    all = JSON.parse(readFileSync(file, "utf8"));
  } catch {}
  return {
    where: file,
    list: async () => Object.values(all),
    put: async (r) => {
      all[r.id] = JSON.parse(JSON.stringify(r));
      mkdirSync(".data", { recursive: true });
      writeFileSync(file, JSON.stringify(all, null, 2));
    },
  };
}

const store = await openStore();
const existing = await store.list();
if (existing.length === 0) throw new Error("레시피가 비어 있어요. 사이트를 한 번 열어 기본 목록을 만든 뒤 다시 실행하세요.");
let order = Math.max(...existing.map((r) => r.order ?? 0));
const now = Date.now();

for (const r of input) {
  if (!r.id || !r.name || !CATEGORIES.includes(r.category)) throw new Error(`잘못된 항목: ${JSON.stringify(r).slice(0, 80)}`);
  const prev = existing.find((e) => e.id === r.id);
  if (hasContent(prev)) {
    console.log(`SKIP ${r.id} (${prev.name}) — 이미 내용이 있어요`);
    continue;
  }
  const recipe = {
    ...prev,
    ...r,
    image: prev?.image,
    order: prev?.order ?? ++order,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  };
  await store.put(recipe);
  console.log(`${prev ? "FILL" : "NEW "} ${r.id} (${r.name}) — 재료 ${r.ingredients.length} · 순서 ${r.cookSteps.length}`);
}
console.log(`저장 위치: ${store.where}`);
