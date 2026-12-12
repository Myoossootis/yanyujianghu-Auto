// Read the ZJS container and the JavaScript syntax trees. Never load the script as a module.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const assert = require("node:assert/strict");
const prettier = require(process.env.SHUTE_PRETTIER || "prettier");
const root = path.join(__dirname, "..", "reference");
const source = fs.readFileSync(path.join(root, "shute-v6.zjs"));
const sha = createHash("sha256").update(source).digest("hex");
const [header, ...steps] = new TextDecoder("utf-8", { fatal: true })
  .decode(source)
  .trimEnd()
  .split(/\r?\n/)
  .map(JSON.parse);
assert.equal(header.count, steps.length);
assert.equal(steps.length, 57, "仅支持此版的步骤布局");
assert.equal(prettier.version, "3.7.4", "请使用 Prettier 3.7.4 重现行号");

const key = (p) => p.key.name ?? p.key.value;
const props = (obj) => Object.fromEntries(obj.properties.map((p) => [key(p), p.value]));
function literal(node) {
  if (!node) return "";
  if (node.type === "ArrayExpression") return node.elements.map(literal).join("、");
  if (node.type === "UnaryExpression" && node.operator === "-") return -node.argument.value;
  if (node.type === "UnaryExpression" && node.operator === "!") return !node.argument.value;
  return node.value ?? "表达式";
}
const file = (i) => "steps/" + String(i).padStart(2, "0") + ".js";
const link = (i, line, label) => "[" + label + "](" + file(i) + "#L" + line + ")";
const lineOf = (node) => node.loc.start.line;
const table = (cols) => ["| " + cols.join(" | ") + " |", "|" + " --- |".repeat(cols.length)];
const row = (values) =>
  "| " + values.map((v) => String(v).replaceAll("|", "\\|").replaceAll("\n", " ")).join(" | ") + " |";
const parse = async (code) => (await prettier.__debug.parse(code, { parser: "babel" })).ast.program.body;

async function inspect() {
  const pages = new Map();
  const bodies = {};
  const modules = table(["步骤", "原始描述", "JS 字节", "排版后行数"]);
  for (const [index, step] of steps.entries()) {
    const i = index + 1;
    assert.equal(step.type, "运行JS代码");
    // Prettier drops the four semicolon-only placeholder steps.
    const code =
      step.jsCode === ";" ? ";\n" : await prettier.format(step.jsCode, { parser: "babel", printWidth: 110 });
    const body = await parse(code);
    pages.set(file(i), code);
    if ([5, 6, 14, 21, 32, 35, 40, 55].includes(i)) bodies[i] = body.map((n) => n.expression);
    modules.push(
      row([link(i, 1, i), step.desc, Buffer.byteLength(step.jsCode), code.split("\n").length - 1]),
    );
  }
  const assignments = (i) => bodies[i].filter((n) => n?.type === "AssignmentExpression");
  const object = (i, name) => assignments(i).find((n) => n.left.name === name).right.properties;
  const executors = new Map();
  for (const n of assignments(32)) {
    if (n.right.type !== "ClassExpression" || n.left.object?.property?.name !== "executor") continue;
    const name = n.left.property.name ?? n.left.property.value;
    if (!executors.has(name)) executors.set(name, []);
    executors.get(name).push(lineOf(n));
  }
  const actions = bodies[35].find((n) => n?.callee?.property?.name === "genConfigs").arguments[0].elements;
  const actionRows = table([
    "动作配置",
    "阶段原文",
    "地图",
    "坐标",
    "时段",
    "冷却",
    "隐藏字段",
    "执行器行号 / 外部文件",
  ]);
  const external = [];
  const matched = new Set();
  const stages = new Map();
  let hidden = 0;
  for (const node of actions) {
    const fields = props(node);
    const get = (k) => literal(fields[k]);
    const name = get("名称");
    if (get("隐藏")) hidden++;
    for (const stage of get("阶段").split("、")) stages.set(stage, (stages.get(stage) || 0) + 1);
    let target;
    if (get("文件")) {
      target = get("文件").replace(/(\.zjs)?$/i, ".zjs");
      external.push(target);
    } else {
      assert(executors.has(name), "缺少执行器 " + name);
      matched.add(name);
      target = executors
        .get(name)
        .map((l) => link(32, l, l))
        .join(" → ");
    }
    actionRows.push(
      row([
        link(35, lineOf(node), name),
        get("阶段"),
        get("地图"),
        fields.x ? get("x") + ", " + get("y") : "",
        get("时段"),
        get("CD") || get("cd") || get("冷却"),
        get("隐藏"),
        target,
      ]),
    );
  }
  const maps = object(5, "maps");
  const dimensions = [];
  const mapData = new Map(maps.map((p) => [key(p), props(p.value)]));
  const inherited = [];
  let resources = 0;
  const mapRows = table(["地图", "宽 × 高", "父地图", "资源条目", "相邻地图 nexts"]);
  for (const p of maps) {
    const m = props(p.value);
    const parent = literal(m.parentMap);
    if (parent) inherited.push(key(p));
    const grid = (parent ? mapData.get(parent) : m)?.arr?.elements;
    if (grid?.length !== literal(m.width) || grid.some((col) => col.elements.length !== literal(m.height)))
      dimensions.push(key(p));
    resources += m.resource?.elements?.length ?? 0;
    mapRows.push(
      row([
        link(5, lineOf(p), key(p)),
        literal(m.width) + " × " + literal(m.height),
        parent,
        m.resource?.elements?.length ?? 0,
        literal(m.nexts),
      ]),
    );
  }
  const images = object(6, "ImageSet");
  const imageRows = table(["图片组", "含 w、h、_ 的对象数"]);
  const shortTemplates = [];
  function countTemplates(node) {
    if (node.type === "ArrayExpression") return node.elements.reduce((a, n) => a + countTemplates(n), 0);
    if (node.type !== "ObjectExpression") return 0;
    const fields = props(node);
    if (fields.w && fields.h && fields._) {
      const bytes = Buffer.from(literal(fields._).replaceAll("|", "/"), "base64");
      if (bytes.length * 8 < literal(fields.w) * literal(fields.h)) shortTemplates.push(lineOf(node));
      return 1;
    }
    return node.properties.reduce((a, p) => a + countTemplates(p.value), 0);
  }
  let templates = 0;
  for (const p of images) {
    const count = countTemplates(p.value);
    templates += count;
    imageRows.push(row([link(6, lineOf(p), key(p)), count]));
  }
  const functions = (i) => assignments(i).filter((n) => n.right.type === "FunctionExpression");
  const duplicates = [...executors].filter(([, lines]) => lines.length > 1).map(([name]) => name);
  const others = [...executors.keys()].filter((name) => !matched.has(name));
  const stats = {
    sha,
    steps: steps.length,
    maps: maps.length,
    groups: images.length,
    templates,
    layout: object(21, "PrimitiveLayout").length,
    ui: assignments(40)[0].right.properties.length,
    actions: actions.length,
    matched: matched.size,
    hidden,
    stages: Object.fromEntries(stages),
    resources,
    inherited,
    dimensions,
    shortTemplates,
    external,
    executors: executors.size,
    definitions: [...executors.values()].flat().length,
    duplicates,
    others,
    hostFunctions: functions(14).length,
    exports: functions(55).length,
  };
  const index = [
    "# shute 第六版源码索引",
    "",
    "原文件 SHA-256 为 `" + sha + "`。行号对应本地排版副本。",
    "",
    "## 动作与执行器",
    "",
    "共 " +
      actions.length +
      " 条配置。左列跳到步骤 35，右列跳到步骤 32。同名赋值按出现顺序排列，最后一次决定后续按名称查找的类。空白表示未直接填写该字段。",
    "",
    ...actionRows,
    "",
    "步骤 32 中未被配置直接同名引用的类包括 " + others.join("、") + "。它们可能由调度器或其他类使用。",
    "",
    "## 脚本步骤",
    "",
    ...modules,
    "",
    "## 地图",
    "",
    "共 " +
      resources +
      " 个 resource 条目，含出口、NPC 等。按步骤 15 引用父地图后，按 arr[x][y] 核对网格，尺寸不符或无网格的地图有 " +
      dimensions.length +
      " 张。",
    "",
    ...mapRows,
    "",
    "## 图片组",
    "",
    "共 " + templates + " 个模板。按每像素一位检查，解码后长度不足的有 " + shortTemplates.length + " 个。",
    "",
    ...imageRows,
    "",
    "## 自动精灵封装",
    "",
    functions(14)
      .map((n) => link(14, lineOf(n), n.left.property.name))
      .join(" · "),
    "",
    "## 对外函数",
    "",
    functions(55)
      .map((n) => link(55, lineOf(n), n.left.property.name))
      .join(" · "),
    "",
  ].join("\n");
  pages.set("index.md", index);
  const check = process.argv.includes("--check");
  if (!check) fs.mkdirSync(path.join(root, "steps"), { recursive: true });
  for (const [name, content] of pages) {
    const dest = path.join(root, name);
    if (check) assert(fs.readFileSync(dest, "utf8") === content, "输出不一致 " + name);
    else fs.writeFileSync(dest, content, "utf8");
  }
  console.log(stats);
}
inspect().catch((err) => {
  console.error(err.message.slice(0, 400));
  process.exitCode = 1;
});
