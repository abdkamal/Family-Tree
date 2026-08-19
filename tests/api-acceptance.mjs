// اختبار قبول على مستوى API ضد نسخة حيّة من التطبيق.
// يتحقّق من تدفّق القبول الكامل عبر الطبقة الخلفية الحقيقية.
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
  const headers = {};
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

async function main() {
  console.log("== API Acceptance ==");

  // 1) تسجيل دخول المدير
  let r = await req("POST", "/api/auth/login", {
    username: ADMIN,
    password: ADMIN_PASS,
  });
  ok("تسجيل دخول المدير", r.status === 200);

  // 2) إضافة الجد الأكبر
  r = await req("POST", "/api/v1/people", {
    fullName: "مصطفى أحمد",
    gender: "MALE",
    lifeStatus: "ALIVE",
    nationalId: "400000001",
    birthDate: "1950-05-10",
  });
  ok("إنشاء الجد الأكبر", r.status === 201);
  const grandId = r.data?.id;

  // 3) الجذر يُضبط تلقائيًا
  r = await req("GET", "/api/v1/tree");
  ok("الجذر = الجد الأكبر", r.data?.rootId === grandId);
  ok("عقدة واحدة في الشجرة", r.data?.nodes?.length === 1);

  // 4-6) إضافة ابنين وابنة عبر العلاقات (شخص جديد)
  async function addChild(parentId, name, gender) {
    const rr = await req("POST", "/api/v1/relationships", {
      action: "add-child",
      personId: parentId,
      mode: "new",
      person: { fullName: name, gender, lifeStatus: "ALIVE" },
      setAsTreeParent: true,
    });
    return rr.data?.id;
  }
  const mohId = await addChild(grandId, "محمد مصطفى", "MALE");
  const ahmId = await addChild(grandId, "أحمد مصطفى", "MALE");
  const fatId = await addChild(grandId, "فاطمة مصطفى", "FEMALE");
  ok("إضافة محمد", !!mohId);
  ok("إضافة أحمد", !!ahmId);
  ok("إضافة فاطمة", !!fatId);

  r = await req("GET", "/api/v1/tree");
  ok("أربع عقد في الشجرة", r.data?.nodes?.length === 4);
  const mohNode = r.data?.nodes?.find((n) => n.id === mohId);
  ok("محمد أبوه الشجري هو الجد", mohNode?.treeParentId === grandId);

  // 7-8) إضافة زوجة لمحمد (شخص جديد)
  r = await req("POST", "/api/v1/relationships", {
    action: "add-spouse",
    personId: mohId,
    mode: "new",
    person: { fullName: "سارة محمود", gender: "FEMALE", lifeStatus: "ALIVE" },
  });
  ok("إضافة زوجة لمحمد", r.status === 201);
  const saraId = r.data?.id;

  // 9) سارة تظهر في تفاصيل محمد
  r = await req("GET", `/api/v1/people/${mohId}`);
  ok("سارة في تفاصيل محمد", r.data?.spouses?.some((s) => s.id === saraId));

  // 10) سارة لا تظهر كعقدة في الشجرة
  r = await req("GET", "/api/v1/tree");
  ok(
    "سارة ليست عقدة في الشجرة",
    !r.data?.nodes?.some((n) => n.id === saraId),
  );

  // 11-12) طفلان لمحمد + عدد الأبناء
  await addChild(mohId, "علي محمد", "MALE");
  await addChild(mohId, "عمر محمد", "MALE");
  r = await req("GET", `/api/v1/people/${mohId}`);
  ok("عدد أبناء محمد = 2", r.data?.childrenCount === 2);

  // 13) العمر يُحسب
  ok("عمر الجد محسوب", /سنة/.test((await req("GET", `/api/v1/people/${grandId}`)).data?.ageLabel));

  // 14-15) شخص متوفى وعمر الوفاة
  r = await req("POST", "/api/v1/people", {
    fullName: "جد متوفى",
    gender: "MALE",
    lifeStatus: "DECEASED",
    birthDate: "1900-01-01",
    deathDate: "1975-01-01",
  });
  const deadId = r.data?.id;
  r = await req("GET", `/api/v1/people/${deadId}`);
  ok("عمر الوفاة صحيح (75)", /توفي عن عمر 75/.test(r.data?.ageLabel));

  // 16-17) رقم هوية مكرّر مرفوض
  r = await req("POST", "/api/v1/people", {
    fullName: "مكرر",
    gender: "MALE",
    lifeStatus: "ALIVE",
    nationalId: "400000001",
  });
  ok("رفض رقم الهوية المكرّر", r.status === 409);

  // 18-19) البحث بالاسم العربي وبالهوية (مدير)
  r = await req("GET", `/api/v1/search?q=${encodeURIComponent("محمد")}`);
  ok("بحث بالاسم العربي", r.data?.results?.some((x) => x.id === mohId));
  r = await req("GET", `/api/v1/search?q=400000001`);
  ok("بحث المدير بالهوية", r.data?.results?.some((x) => x.id === grandId));

  // بحث مع تطبيع (احمد بدون همزة يطابق أحمد)
  r = await req("GET", `/api/v1/search?q=${encodeURIComponent("احمد")}`);
  ok("تطبيع البحث العربي", r.data?.results?.some((x) => x.id === ahmId));

  // 20-23) الفلاتر عبر حمولة الشجرة (الإناث)
  r = await req("GET", "/api/v1/tree");
  const females = r.data?.nodes?.filter((n) => n.gender === "FEMALE");
  ok("عقدة أنثى واحدة ظاهرة (فاطمة)", females?.length === 1 && females[0].id === fatId);
  const adults = r.data?.nodes?.filter((n) => n.age != null && n.age >= 18);
  ok("يوجد بالغون (>=18) في الحمولة", adults?.length >= 1);

  // إنشاء مشاهد
  r = await req("POST", "/api/v1/users", {
    username: "viewer1",
    password: "viewer-pass-123",
    role: "VIEWER",
  });
  ok("إنشاء مشاهد", r.status === 201);

  // 28-30) قيود المشاهد
  const adminCookie = cookie;
  cookie = "";
  r = await req("POST", "/api/auth/login", {
    username: "viewer1",
    password: "viewer-pass-123",
  });
  ok("تسجيل دخول المشاهد", r.status === 200);
  r = await req("GET", `/api/v1/people/${grandId}`);
  ok("المشاهد لا يرى رقم الهوية", r.data?.nationalId === null);
  ok("المشاهد لا يرى الهاتف", r.data?.phone === null);
  r = await req("POST", "/api/v1/people", {
    fullName: "ممنوع",
    gender: "MALE",
    lifeStatus: "ALIVE",
  });
  ok("المشاهد لا يستطيع الإنشاء (403)", r.status === 403);

  // 31) تسجيل الخروج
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
