// اختبار قبول على مستوى API ضد نسخة حيّة من التطبيق (أسماء منظّمة).
// التشغيل: BASE=http://host:port node tests/api-acceptance.mjs

const BASE = process.env.BASE || "http://127.0.0.1:3000";
const ADMIN = process.env.ADMIN_USER || "admin";
const ADMIN_PASS = process.env.ADMIN_PASS || "admin-e2e-password";

let cookie = "";
let pass = 0;
let fail = 0;

function ok(name, cond) {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}`);
  }
}

async function req(method, path, body, useCookie = true) {
  // الخادم يرفض الطلبات غير الآمنة بلا Origin مطابق (حماية CSRF)
  const headers = { Origin: new URL(BASE).origin };
  if (body) headers["Content-Type"] = "application/json";
  if (useCookie && cookie) headers["Cookie"] = cookie;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not json */
  }
  return { status: res.status, data };
}

// نفس قاعدة اشتقاق اسم الطفل من الأب (مطابقة لـ lib/names)
function childDefaults(parent) {
  return {
    fatherName: parent.firstName ?? null,
    grandfatherName: parent.fatherName ?? null,
    familyName: parent.familyName ?? null,
  };
}

async function addChild(parentId, firstName, gender) {
  const parent = (await req("GET", `/api/v1/people/${parentId}`)).data;
  const d = childDefaults(parent);
  const rr = await req("POST", "/api/v1/relationships", {
    action: "add-child",
    personId: parentId,
    mode: "new",
    setAsTreeParent: true,
    person: { firstName, gender, lifeStatus: "ALIVE", ...d },
  });
  return rr.data?.id;
}

async function main() {
  console.log("== API Acceptance (structured names) ==");

  let r = await req("POST", "/api/auth/login", {
    username: ADMIN,
    password: ADMIN_PASS,
  });
  ok("تسجيل دخول المدير", r.status === 200);

  // الجد الأكبر: مصطفى محمود أحمد أبو عقول
  r = await req("POST", "/api/v1/people", {
    firstName: "مصطفى",
    fatherName: "محمود",
    grandfatherName: "أحمد",
    familyName: "أبو عقول",
    gender: "MALE",
    lifeStatus: "ALIVE",
    nationalId: "400000001",
    birthDate: "1950-05-10",
  });
  ok("إنشاء الجد الأكبر", r.status === 201);
  const grandId = r.data?.id;

  r = await req("GET", `/api/v1/people/${grandId}`);
  ok(
    "الاسم المشتق للجد صحيح",
    r.data?.fullName === "مصطفى محمود أحمد أبو عقول",
  );

  r = await req("GET", "/api/v1/tree");
  ok("الجذر = الجد الأكبر", r.data?.rootId === grandId);

  // أبناء عبر التعبئة التلقائية
  const mohId = await addChild(grandId, "محمد", "MALE");
  const ahmId = await addChild(grandId, "أحمد", "MALE");
  const fatId = await addChild(grandId, "فاطمة", "FEMALE");

  r = await req("GET", `/api/v1/people/${mohId}`);
  ok(
    "اسم الابن مشتق بالوراثة: محمد مصطفى محمود أبو عقول",
    r.data?.fullName === "محمد مصطفى محمود أبو عقول",
  );
  ok("وراثة اسم الأب = مصطفى", r.data?.fatherName === "مصطفى");
  ok("وراثة اسم الجد = محمود", r.data?.grandfatherName === "محمود");
  ok("وراثة العائلة = أبو عقول", r.data?.familyName === "أبو عقول");

  r = await req("GET", "/api/v1/tree");
  ok("أربع عقد في الشجرة", r.data?.nodes?.length === 4);

  // زوجة (لا تظهر في الشجرة)
  r = await req("POST", "/api/v1/relationships", {
    action: "add-spouse",
    personId: mohId,
    mode: "new",
    person: {
      firstName: "سارة",
      fatherName: "محمود",
      familyName: "النجار",
      gender: "FEMALE",
      lifeStatus: "ALIVE",
    },
  });
  const saraId = r.data?.id;
  r = await req("GET", `/api/v1/people/${mohId}`);
  ok("الزوجة في تفاصيل محمد", r.data?.spouses?.some((s) => s.id === saraId));
  r = await req("GET", "/api/v1/tree");
  ok("الزوجة ليست عقدة في الشجرة", !r.data?.nodes?.some((n) => n.id === saraId));

  // الجيل الثالث
  const aliId = await addChild(mohId, "علي", "MALE");
  await addChild(mohId, "عمر", "MALE");
  r = await req("GET", `/api/v1/people/${aliId}`);
  ok(
    "الجيل الثالث: علي محمد مصطفى أبو عقول",
    r.data?.fullName === "علي محمد مصطفى أبو عقول",
  );
  r = await req("GET", `/api/v1/people/${mohId}`);
  ok("عدد أبناء محمد = 2", r.data?.childrenCount === 2);

  // العمر + الوفاة
  ok("عمر الجد محسوب", /سنة/.test((await req("GET", `/api/v1/people/${grandId}`)).data?.ageLabel));
  r = await req("POST", "/api/v1/people", {
    firstName: "جد",
    familyName: "متوفى",
    gender: "MALE",
    lifeStatus: "DECEASED",
    birthDate: "1900-01-01",
    deathDate: "1975-01-01",
  });
  r = await req("GET", `/api/v1/people/${r.data?.id}`);
  ok("عمر الوفاة صحيح (75)", /توفي عن عمر 75/.test(r.data?.ageLabel));

  // رقم هوية مكرّر
  r = await req("POST", "/api/v1/people", {
    firstName: "مكرر",
    gender: "MALE",
    lifeStatus: "ALIVE",
    nationalId: "400000001",
  });
  ok("رفض رقم الهوية المكرّر", r.status === 409);

  // البحث بكل أجزاء الاسم + التطبيع + متعدد الكلمات
  const search = async (q) =>
    (await req("GET", `/api/v1/search?q=${encodeURIComponent(q)}`)).data
      ?.results ?? [];
  ok("بحث: محمد", (await search("محمد")).some((x) => x.id === mohId));
  ok("بحث: أبو عقول", (await search("أبو عقول")).some((x) => x.id === mohId));
  ok("بحث: مصطفى (جزء الجد)", (await search("مصطفى")).some((x) => x.id === mohId));
  ok("بحث متعدد: محمد مصطفى", (await search("محمد مصطفى")).some((x) => x.id === mohId));
  ok("تطبيع: احمد بلا همزة", (await search("احمد")).some((x) => x.id === ahmId));
  ok("بحث المدير بالهوية", (await search("400000001")).some((x) => x.id === grandId));

  // الفلاتر (إناث)
  r = await req("GET", "/api/v1/tree");
  const females = r.data?.nodes?.filter((n) => n.gender === "FEMALE");
  ok("أنثى واحدة ظاهرة (فاطمة)", females?.length === 1 && females[0].id === fatId);

  // مشاهد
  r = await req("POST", "/api/v1/users", {
    username: "viewer1",
    password: "viewer-pass-123",
    role: "VIEWER",
  });
  ok("إنشاء مشاهد", r.status === 201);
  const adminCookie = cookie;
  cookie = "";
  r = await req("POST", "/api/auth/login", {
    username: "viewer1",
    password: "viewer-pass-123",
  });
  ok("تسجيل دخول المشاهد", r.status === 200);
  r = await req("GET", `/api/v1/people/${grandId}`);
  ok("المشاهد لا يرى الهوية", r.data?.nationalId === null);
  ok("المشاهد يرى الاسم المشتق", r.data?.fullName === "مصطفى محمود أحمد أبو عقول");
  r = await req("POST", "/api/v1/people", {
    firstName: "ممنوع",
    gender: "MALE",
    lifeStatus: "ALIVE",
  });
  ok("المشاهد لا يستطيع الإنشاء (403)", r.status === 403);

  cookie = adminCookie;
  r = await req("POST", "/api/auth/logout");
  ok("تسجيل الخروج", r.status === 200);

  console.log(`\nنتيجة: ${pass} ناجح، ${fail} فاشل`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("خطأ فادح:", e);
  process.exit(1);
});
