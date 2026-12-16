/* Saf mantık modülleri için hızlı testler: node tests/run-tests.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = path.join(__dirname, '..', 'js');
const ctx = { console, globalThis: null, TextEncoder };
ctx.globalThis = ctx;
vm.createContext(ctx);
// Testler varsayılan dil (İngilizce) ile çalışır: vm bağlamında navigator yok
for (const f of ['i18n.js', 'util.js', 'markdown.js', 'theme.js', 'uml.js', 'model.js', 'geometry.js', 'dialogue.js', 'render.js', 'layout.js', 'templates.js', 'csharp.js', 'mermaid.js', 'zip.js', 'io.js', 'page-export.js', 'presentation.js', 'character-export.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const App = ctx.App;
let passed = 0, failed = 0;
const plain = (x) => JSON.parse(JSON.stringify(x));
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e).toString().split('\n').slice(0, 4).join('\n       ')); }
}

/* ---------- Sunum ve PDF ---------- */
test('sayfa dışa aktarımı: A4 ve A3 boyutları PDF puntolarına ve PNG piksellerine çevrilir', () => {
  for (const [width, height, px, py] of [[210, 297, 2480, 3508], [420, 297, 4961, 3508]]) {
    const [w, h] = App.PageExport.dimensions(width, height, 72);
    assert(Math.abs(w / 72 * 25.4 - width) < .001 && Math.abs(h / 72 * 25.4 - height) < .001);
    assert.deepStrictEqual(plain(App.PageExport.dimensions(width, height, 300).map(Math.round)), [px, py]);
  }
});
test('sayfa dışa aktarımı: negatif koordinatlar ve farklı yönlerde kırpmadan ortalama', () => {
  const box = { x: -280, y: -170, width: 320, height: 240 };
  for (const [w, h] of [[210, 297], [297, 210], [420, 297]]) {
    const [x, y, width, height] = App.PageExport.pageBox(box, w, h);
    assert(Math.abs(width / height - w / h) < 1e-6);
    assert(width >= box.width && height >= box.height);
    assert(Math.abs(x + width / 2 + 120) < 1e-6);
    assert(Math.abs(y + height / 2 + 50) < 1e-6);
  }
});
test('sunum: üyeler bağımsız gizlenir, asıl kart ve görünüm değişmez', () => {
  const tab = App.Model.newTab('Sample');
  const card = App.Model.createNode('class', 32, 40, {
    name: 'User', attributes: '- email : string', methods: '+ Login() : bool', fs: 18, w: 440,
  });
  tab.nodes.push(card);
  const original = plain(tab);
  for (const fields of [true, false]) for (const methods of [true, false]) {
    const view = App.Presentation.project(tab, { fields, methods, compact: true });
    const svg = App.Render.renderTab(view, App.Theme.themes.light).nodes;
    assert.strictEqual(svg.includes('email'), fields);
    assert.strictEqual(svg.includes('Login'), methods);
    assert.strictEqual(view.nodes[0].showMembers, fields || methods);
    assert.deepStrictEqual(plain(App.Geo.center(App.Geo.bounds(view.nodes[0]))), plain(App.Geo.center(App.Geo.bounds(card))));
  }
  assert.deepStrictEqual(plain(tab), original);
});

test('sunum: simgesiz ve büyük başlıklar yalnızca sunum kopyasında çizilir', () => {
  const tab = App.Model.newTab('Slides');
  const card = App.Model.createNode('class', 0, 0, {
    name: 'Öğrenci', stereotype: 'ScriptableObject', fs: 16, w: 410, methods: '+ Oku() : bool',
  });
  tab.nodes.push(card);
  const render = t => App.Render.renderTab(t, App.Theme.themes.dark).nodes;
  const editor = render(tab);
  assert(editor.includes('translate(-10 -10)') && editor.includes('font-size="14"'));
  for (const compact of [false, true]) {
    const view = App.Presentation.project(tab, { compact, methods: true });
    const svg = render(view);
    assert(!svg.includes('translate(-10 -10)'));
    assert(/font-size="20"[^>]*text-anchor="middle"[^>]*>Öğrenci</.test(svg));
    assert(svg.includes('font-size="14"') && svg.includes('Oku()'));
    const b = App.Geo.bounds(view.nodes[0]);
    assert(b.w >= App.U.measure('Öğrenci', App.Geo.SLIDE_CL.nameFont(false)) * 16 / 13);
  }
  assert.strictEqual(render(tab), editor);
});

test('sunum: seçim ve not filtresi açıkta bağlantı bırakmaz', () => {
  const tab = App.Model.newTab('Subset');
  const a = App.Model.createNode('class', 0, 0, { showMembers: false, methods: '+ Secret()' });
  const b = App.Model.createNode('note', 0, 200);
  const c = App.Model.createNode('class', 0, 400);
  tab.nodes.push(a, b, c);
  tab.edges.push(App.Model.createEdge(a.id, b.id, 'dependency'), App.Model.createEdge(a.id, c.id, 'association'));
  const view = App.Presentation.project(tab, { notes: false, methods: true }, new Set([a.id, b.id]));
  assert.strictEqual(view.nodes.length, 1);
  assert.strictEqual(view.edges.length, 0);
  assert.strictEqual(view.nodes[0].showMembers, false);
  assert.strictEqual(App.Presentation.project(tab, { notes: true }).edges.length, 2);
});

test('sunum: yatay ve dikey boşluklarla elle bükülmüş çizgiler birlikte daralır', () => {
  const tab = App.Model.newTab('Compact');
  const a = App.Model.createNode('process', 0, 0, { w: 120, h: 80 });
  const b = App.Model.createNode('process', 1120, 1080, { w: 120, h: 80 });
  tab.nodes.push(a, b);
  tab.edges.push(App.Model.createEdge(a.id, b.id, 'flow', { points: [{ x: 620, y: 580 }] }));
  const view = App.Presentation.project(tab, { compact: true });
  assert.deepStrictEqual(plain(view.edges[0].points), [{ x: 146, y: 106 }]);
  assert.strictEqual(view.nodes[1].x, 172);
  assert.strictEqual(view.nodes[1].y, 132);
  assert.strictEqual(tab.edges[0].points[0].x, 620);
});

test('sunum: yön değişince tek satır yeniden dizilir, kartlar çakışmaz', () => {
  const tab = App.Model.newTab('Cards');
  for (let i = 0; i < 12; i++) {
    const card = App.Model.createNode('class', 440 * i, 0, {
      name: 'Class' + i, stereotype: 'MonoBehaviour', fs: i % 2 ? 13 : 16,
      attributes: '- id : int', methods: '+ Execute() : bool',
    });
    if (i) tab.edges.push(App.Model.createEdge(tab.nodes[i - 1].id, card.id, 'association'));
    tab.nodes.push(card);
  }
  const source = plain(tab);
  for (const orientation of ['portrait', 'landscape']) for (const show of [true, false]) {
    const view = App.Presentation.project(tab, { orientation, compact: true, fields: show, methods: show });
    const bounds = App.Geo.contentBounds(view);
    assert.strictEqual(bounds.h > bounds.w, orientation === 'portrait');
    const boxes = view.nodes.map(App.Geo.bounds);
    boxes.forEach((a, i) => {
      for (const b of boxes.slice(i + 1)) {
        assert(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y);
      }
    });
    assert.strictEqual(App.Geo.computeEdges(view).size, tab.edges.length);
    assert(!/NaN|undefined/.test(App.Render.renderTab(view, App.Theme.themes.light).edges));
  }
  assert.deepStrictEqual(plain(tab), source);
});

test('sunum: yoğun sınıf ağında bağlantılar kartlardan geçmez, önizleme tekrarlanabilir', () => {
  const tab = App.Model.newTab('Network');
  for (let i = 0; i < 20; i++) {
    tab.nodes.push(App.Model.createNode('class', i * 300, 0, {
      name: 'Node' + i, fs: i % 3 === 0 ? 16 : 13, methods: '+ Run() : bool',
    }));
  }
  function link(a, b) {
    tab.edges.push(App.Model.createEdge(tab.nodes[a].id, tab.nodes[b].id, 'association'));
  }
  for (let i = 0; i < 15; i++) {
    link(i, i + 5);
    if (i % 2 === 0) link(i, i + 4);
  }
  link(0, 19);
  link(19, 6);
  const original = plain(tab);
  for (const orientation of ['portrait', 'landscape']) {
    const opts = { orientation, compact: true, methods: orientation === 'portrait' };
    const view = App.Presentation.project(tab, opts);
    assert.deepStrictEqual(plain(view), plain(App.Presentation.project(tab, opts)));
    const geom = App.Geo.computeEdges(view);
    assert.strictEqual(geom.size, tab.edges.length);
    const boxes = view.nodes.map(App.Geo.bounds);
    for (const { pts } of geom.values()) {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        // Geo.simplify yarım birimden kısa parçaları birleştirir.
        assert(Math.abs(a.x - b.x) < .5 || Math.abs(a.y - b.y) < .5);
        for (const box of boxes) {
          assert(Math.max(a.x, b.x) <= box.x || Math.min(a.x, b.x) >= box.x + box.w ||
            Math.max(a.y, b.y) <= box.y || Math.min(a.y, b.y) >= box.y + box.h);
        }
      }
    }
  }
  assert.deepStrictEqual(plain(tab), original);
});

test('sunum: yan yana kartların arasına sığmayan etiket ayrı bir çizgiye taşınır', () => {
  const tab = App.Model.newTab('Labels');
  const a = App.Model.createNode('class', 0, 0), b = App.Model.createNode('class', 250, 0);
  tab.nodes.push(a, b);
  tab.edges.push(App.Model.createEdge(a.id, b.id, 'inheritance', { label: 'Inheritance' }));
  const view = App.Presentation.project(tab, { orientation: 'landscape', compact: true });
  const g = App.Geo.computeEdges(view).get(tab.edges[0].id);
  assert.strictEqual(view.edges[0].label, 'Inheritance');
  for (const box of view.nodes.map(App.Geo.bounds)) assert(g.labelPos.y - 10 > box.y + box.h);
});

test('sunum: seçili kartların düzeni, elle çizilmiş bağlantılar ve geri dönüş', () => {
  const tab = App.Model.newTab('Selection');
  const [a, b, c] = [0, 500, 1000].map(x => App.Model.createNode('class', x, 0));
  tab.nodes.push(a, b, c);
  tab.edges.push(App.Model.createEdge(a.id, b.id, 'association', { points: [{ x: 350, y: 700 }] }));
  const selected = new Set([a.id, b.id]);
  const portrait = App.Presentation.project(tab, { orientation: 'portrait' }, selected);
  assert.strictEqual(portrait.nodes.length, 2);
  assert.strictEqual(portrait.nodes[0].x, portrait.nodes[1].x);
  assert.notStrictEqual(portrait.nodes[0].y, portrait.nodes[1].y);
  assert(!portrait.edges[0].points);
  const original = App.Presentation.project(tab, { orientation: 'portrait', reflow: false }, selected);
  assert.deepStrictEqual(plain(original), plain(App.Presentation.project(tab, { orientation: 'auto' }, selected)));
  assert.deepStrictEqual(plain(original.edges), plain(tab.edges));
});

test('sunum: dikey sayfada paket sınırları içerikleriyle birlikte taşınır', () => {
  const tab = App.Model.newTab('Package');
  const frame = App.Model.createNode('frame', 0, 0, { w: 2000, h: 300 });
  tab.nodes.push(frame);
  for (let i = 0; i < 5; i++) tab.nodes.push(App.Model.createNode('class', i * 350 + 50, 60));
  const view = App.Presentation.project(tab, { orientation: 'portrait', compact: true });
  const [f, ...cards] = view.nodes.map(App.Geo.bounds);
  assert(f.h > f.w);
  for (const b of cards) {
    assert(b.x >= f.x && b.y >= f.y + 28 && b.x + b.w <= f.x + f.w && b.y + b.h <= f.y + f.h);
  }
  assert.strictEqual(frame.w, 2000);
});

test('sunum: otomatik ve elle seçilen kâğıt yönü', () => {
  const size = App.Presentation.paperSize;
  assert.deepStrictEqual(plain(size('A4', 'auto', { width: 500, height: 200 })), [297, 210]);
  assert.deepStrictEqual(plain(size('A3', 'auto', { width: 10, height: 200 })), [297, 420]);
  assert.deepStrictEqual(plain(size('A4', 'portrait', { width: 500, height: 200 })), [210, 297]);
  assert.deepStrictEqual(plain(size('A3', 'landscape', { width: 10, height: 200 })), [420, 297]);
});

/* ---------- Üye ayrıştırma ---------- */
test('parseMember: UML alanı', () => {
  const m = App.UML.parseMember('- speed : float = 5f');
  assert.strictEqual(m.vis, '-'); assert.strictEqual(m.name, 'speed'); assert.strictEqual(m.type, 'float'); assert.strictEqual(m.def, '5f');
});
test('parseMember: metot', () => {
  const m = App.UML.parseMember('+ Move(dir : Vector3, speed : float = 2) : void');
  assert.ok(m.isMethod); assert.strictEqual(m.name, 'Move'); assert.strictEqual(m.params.length, 2);
  assert.strictEqual(m.params[1].type, 'float'); assert.strictEqual(m.params[1].def, '2'); assert.strictEqual(m.ret, 'void');
});
test('parseMember: statik özellik', () => {
  const m = App.UML.parseMember('+ {static} Instance : GameManager {get; private set;}');
  assert.ok(m.mods.has('static')); assert.strictEqual(m.prop, 'get; private set;'); assert.strictEqual(m.type, 'GameManager');
});
test('parseMember: C# tarzı', () => {
  const m = App.UML.parseMember('public static Dictionary<string, int> map');
  assert.strictEqual(m.vis, '+'); assert.ok(m.mods.has('static')); assert.strictEqual(m.type, 'Dictionary<string, int>'); assert.strictEqual(m.name, 'map');
});
test('parseMember: event', () => {
  const m = App.UML.parseMember('+ OnDie : event Action<int>');
  assert.ok(m.mods.has('event')); assert.strictEqual(m.type, 'Action<int>');
});

/* ---------- C# içe aktarma ---------- */
const SRC = `
using UnityEngine;
using System.Collections.Generic;
namespace Game.Core {
  /// <summary>Oyuncu</summary>
  [RequireComponent(typeof(Rigidbody))]
  public class Player : MonoBehaviour, IDamageable
  {
      [SerializeField] private float speed = 5f; // hız
      [Header("Refs")] [SerializeField] Weapon weapon;
      public List<Item> items = new List<Item>();
      private Dictionary<string, int> stats = new() { { "a", 1 } };
      public static Player Instance { get; private set; }
      public int Health { get; set; } = 100;
      public bool IsDead => Health <= 0;
      public event System.Action<int> OnHit;
      private System.Action cb = () => { Debug.Log("x{y}"); };
      const int MAX = 3;
      string s = $"hp: {Health} {{x}}";
      void Awake() { Instance = this; if (x) { } }
      public void TakeDamage(float amount) => Health -= (int)amount;
      private IEnumerator Routine(int count = 2) { yield return null; }
      public T Find<T>() where T : Component { return GetComponent<T>(); }
      public Player(int a) : base() { }
      [System.Serializable] public class Nested { public int v; }
  }
  public interface IDamageable { void TakeDamage(float amount); int Priority { get; } }
  public enum State { Idle, Run = 2, [Obsolete] Jump }
  public abstract class Weapon : MonoBehaviour { public abstract void Fire(); protected virtual void Reload() {} }
  [CreateAssetMenu] public class Item : ScriptableObject { public string itemName; }
  public partial class Player { public void Extra() {} }
}
`;
test('C# içe aktarım: tipler', () => {
  const types = App.CSharp.parseSources([SRC]);
  const names = types.map((t) => t.name).sort();
  assert.deepStrictEqual(plain(names), ['IDamageable', 'Item', 'Nested', 'Player', 'State', 'Weapon']);
  const p = types.find((t) => t.name === 'Player');
  assert.deepStrictEqual(plain(p.bases), ['MonoBehaviour', 'IDamageable']);
  assert.strictEqual(p.ns, 'Game.Core');
  const fields = p.fields.map((f) => f.name);
  assert.deepStrictEqual(plain(fields), ['speed', 'weapon', 'items', 'stats', 'OnHit', 'cb', 'MAX', 's']);
  const props = p.props.map((f) => f.name);
  assert.deepStrictEqual(plain(props), ['Instance', 'Health', 'IsDead']);
  const meths = p.methods.map((m) => m.name);
  assert.deepStrictEqual(plain(meths), ['Awake', 'TakeDamage', 'Routine', 'Find<T>', 'Player', 'Extra']);
  assert.strictEqual(p.methods.find((m) => m.name === 'Player').ctor, true);
  assert.strictEqual(p.props[0].acc, 'get; private set;');
  const st = types.find((t) => t.name === 'State');
  assert.deepStrictEqual(plain(st.values), ['Idle', 'Run', 'Jump']);
  const ifc = types.find((t) => t.name === 'IDamageable');
  assert.strictEqual(ifc.methods.length, 1); assert.strictEqual(ifc.props.length, 1);
});
test('C# içe aktarım: diyagram + ilişkiler', () => {
  const types = App.CSharp.parseSources([SRC]);
  const frag = App.CSharp.buildDiagram(types);
  const byName = new Map(frag.nodes.map((n) => [n.name, n]));
  assert.strictEqual(byName.get('Player').stereotype, 'MonoBehaviour');
  assert.strictEqual(byName.get('Item').stereotype, 'ScriptableObject');
  assert.strictEqual(byName.get('IDamageable').stereotype, 'interface');
  assert.strictEqual(byName.get('Weapon').abstract, true);
  assert.strictEqual(byName.get('Nested').stereotype, 'Serializable');
  const rel = (a, b) => frag.edges.find((e) => e.from === byName.get(a).id && e.to === byName.get(b).id);
  assert.strictEqual(rel('Player', 'IDamageable').type, 'realization');
  assert.strictEqual(rel('Player', 'Weapon').type, 'association');
  assert.strictEqual(rel('Player', 'Item').dstLabel, '*');
  assert.ok(/- speed : float = 5f/.test(byName.get('Player').attributes));
  assert.ok(/\+ \{static\} Instance : Player \{get; private set;\}/.test(byName.get('Player').attributes));
  assert.ok(/\+ TakeDamage\(amount : float\) : void/.test(byName.get('Player').methods));
});

/* ---------- C# dışa aktarma ---------- */
test('C# dışa aktarım: MonoBehaviour + arayüz + singleton', () => {
  const tab = App.Model.newTab('t');
  const a = App.Model.createNode('class', 0, 0, { name: 'GameManager', stereotype: 'MonoBehaviour', attributes: '+ {static} Instance : GameManager {get; private set;}\n- speed : float = 5\n+ items : List<Item>', methods: '- Awake() : void\n+ Spawn() : IEnumerator\n+ Count() : int' });
  const i = App.Model.createNode('class', 0, 0, { name: 'IDamageable', stereotype: 'interface', methods: '+ TakeDamage(amount : float) : void' });
  tab.nodes.push(a, i);
  tab.edges.push(App.Model.createEdge(a.id, i.id, 'realization'));
  const out = App.CSharp.generateClass(a, tab);
  assert.strictEqual(out.fileName, 'GameManager.cs');
  const c = out.code;
  assert.ok(c.includes('public class GameManager : MonoBehaviour, IDamageable'), c);
  assert.ok(c.includes('[SerializeField] private float speed = 5f;'), c);
  assert.ok(c.includes('public static GameManager Instance { get; private set; }'), c);
  assert.ok(c.includes('DontDestroyOnLoad(gameObject);'), c);
  assert.ok(c.includes('public void TakeDamage(float amount)'), c);
  assert.ok(c.includes('using System.Collections.Generic;'), c);
  assert.ok(c.includes('yield return null;'), c);
  const ic = App.CSharp.generateClass(i, tab).code;
  assert.ok(ic.includes('void TakeDamage(float amount);'), ic);
});
test('C# dışa aktarım: ScriptableObject, Editor, enum, namespace', () => {
  const tab = App.Model.newTab('t');
  const so = App.Model.createNode('class', 0, 0, { name: 'ItemData', stereotype: 'ScriptableObject', attributes: '+ value : int = 10', namespace: 'Game.Data' });
  const ed = App.Model.createNode('class', 0, 0, { name: 'PlayerEditor', stereotype: 'Editor', methods: '+ OnInspectorGUI() : void' });
  const en = App.Model.createNode('class', 0, 0, { name: 'State', stereotype: 'enum', attributes: 'Idle\nRun' });
  tab.nodes.push(so, ed, en);
  const s = App.CSharp.generateClass(so, tab).code;
  assert.ok(s.includes('[CreateAssetMenu(fileName = "New ItemData", menuName = "ScriptableObjects/ItemData")]'), s);
  assert.ok(s.includes('namespace Game.Data\n{'), s);
  const e = App.CSharp.generateClass(ed, tab);
  assert.strictEqual(e.fileName, 'Editor/PlayerEditor.cs');
  assert.ok(e.code.includes('[CustomEditor(typeof(Player))]'), e.code);
  assert.ok(e.code.includes('public override void OnInspectorGUI()'), e.code);
  const n = App.CSharp.generateClass(en, tab).code;
  assert.ok(n.includes('public enum State\n{\n    Idle,\n    Run\n}'), n);
});
test('C# gidiş-dönüş: üretilen kod tekrar ayrıştırılabilir', () => {
  const tab = App.Model.newTab('t');
  for (const it of App.Templates.items.filter((x) => x.section === 'unity' || x.section === 'patterns')) {
    const frag = it.build();
    frag.nodes.forEach((n) => { n.id = it.id + n.id; });
    (frag.edges || []).forEach((e) => { e.from = it.id + e.from; e.to = it.id + e.to; e.id = it.id + e.id; });
    tab.nodes.push(...frag.nodes); tab.edges.push(...(frag.edges || []));
  }
  const files = App.CSharp.generateAll(tab);
  assert.ok(files.length > 15);
  for (const f of files) {
    const types = App.CSharp.parseSource(f.code);
    assert.ok(types.length >= 1, 'ayrıştırılamadı: ' + f.fileName + '\n' + f.code);
    // parantez dengesi
    const open = (f.code.match(/\{/g) || []).length, close = (f.code.match(/\}/g) || []).length;
    assert.strictEqual(open, close, f.fileName);
  }
});

/* ---------- Mermaid ---------- */
test('Mermaid flowchart içe aktarım', () => {
  const r = App.Mermaid.importMermaid(`flowchart TD
    A([Başla]) --> B{Koşul?}
    B -->|Evet| C[İşlem]
    B -- Hayır --> D[/Girdi/]
    C & D --> E((x))
    E -.-> F[[Alt]]
    my-node --> A`);
  assert.strictEqual(r.kind, 'flow');
  const t = new Map(r.nodes.map((n) => [n.text, n.type]));
  assert.strictEqual(t.get('Başla'), 'terminator');
  assert.strictEqual(t.get('Koşul?'), 'decision');
  assert.strictEqual(t.get('Girdi'), 'io');
  assert.strictEqual(t.get('Alt'), 'subprocess');
  assert.strictEqual(t.get('my-node'), 'process');
  assert.strictEqual(r.edges.length, 7);
  assert.strictEqual(r.edges.filter((e) => e.label === 'Evet').length, 1);
  assert.strictEqual(r.edges.filter((e) => e.label === 'Hayır').length, 1);
  assert.strictEqual(r.edges.filter((e) => e.dash).length, 1);
});
test('Mermaid classDiagram içe aktarım', () => {
  const r = App.Mermaid.importMermaid(`classDiagram
    class Animal {
      <<abstract>>
      +String name
      +int age$
      +makeSound()* void
      +move(int distance) bool
    }
    class IDamageable {
      <<interface>>
      +TakeDamage(float amount)
    }
    Animal <|-- Dog
    Dog ..|> IDamageable
    Zoo "1" o-- "*" Animal : contains
    Dog : +bark() void`);
  const by = new Map(r.nodes.map((n) => [n.name, n]));
  assert.ok(by.get('Animal').attributes.includes('+ name : String'));
  assert.ok(by.get('Animal').attributes.includes('+ {static} age : int'));
  assert.ok(by.get('Animal').methods.includes('+ {abstract} makeSound() : void'));
  assert.ok(by.get('Animal').methods.includes('+ move(distance : int) : bool'));
  assert.strictEqual(by.get('IDamageable').stereotype, 'interface');
  assert.ok(by.get('Dog').methods.includes('+ bark() : void'));
  const e1 = r.edges.find((e) => e.type === 'inheritance');
  assert.strictEqual(e1.from, by.get('Dog').id); assert.strictEqual(e1.to, by.get('Animal').id);
  const e2 = r.edges.find((e) => e.type === 'aggregation');
  assert.strictEqual(e2.from, by.get('Zoo').id); assert.strictEqual(e2.srcLabel, '1'); assert.strictEqual(e2.dstLabel, '*'); assert.strictEqual(e2.label, 'contains');
});
test('Mermaid dışa -> içe gidiş-dönüş', () => {
  const tab = App.Model.newTab('t');
  const frag = App.Templates.byId('statepattern').build();
  tab.nodes.push(...frag.nodes); tab.edges.push(...frag.edges);
  const flow = App.Templates.byId('for').build();
  tab.nodes.push(...flow.nodes); tab.edges.push(...flow.edges.map((e) => Object.assign(e, { id: 'f' + e.id })));
  const txt = App.Mermaid.toMermaidClass(tab);
  const back = App.Mermaid.importMermaid(txt);
  assert.strictEqual(back.nodes.length, 5);
  assert.strictEqual(back.edges.length, 4);
  const ftxt = App.Mermaid.toMermaidFlow(tab);
  const fb = App.Mermaid.importMermaid(ftxt);
  assert.strictEqual(fb.nodes.length, 5);
  assert.strictEqual(fb.edges.length, 5);
  assert.ok(App.Mermaid.toPlantUML(tab).includes('IdleState ..|> IState'));
});

/* ---------- Geometri / yerleşim ---------- */
test('Kenar geometrisi tüm şablonlar için sonlu', () => {
  for (const it of App.Templates.items) {
    const frag = it.build();
    const tab = App.Model.newTab('t');
    tab.nodes = frag.nodes; tab.edges = frag.edges || [];
    for (const r of ['orthogonal', 'straight', 'curved']) {
      tab.routing = r;
      const g = App.Geo.computeEdges(tab);
      assert.strictEqual(g.size, tab.edges.length, it.id);
      for (const v of g.values()) {
        assert.ok(v.pts.every((p) => isFinite(p.x) && isFinite(p.y)), it.id + ' ' + r);
        assert.ok(!/NaN/.test(v.d), it.id + ' ' + r + ' ' + v.d);
      }
      const out = App.Render.renderTab(tab, App.Theme.themes.dark, { live: true });
      assert.ok(!/NaN|undefined/.test(out.nodes + out.edges + out.labels + out.frames), it.id + ' render');
    }
  }
});
test('Dik rota: hizalı düğümler düz çizgi', () => {
  const tab = App.Model.newTab('t');
  const a = App.Model.createNode('process', 0, 0), b = App.Model.createNode('process', 0, 200);
  tab.nodes.push(a, b); tab.edges.push(App.Model.createEdge(a.id, b.id, 'flow'));
  const g = [...App.Geo.computeEdges(tab).values()][0];
  assert.strictEqual(g.pts.length, 2);
});
function bendTab(routing, bx, by, points, sides) {
  const tab = App.Model.newTab('t');
  tab.routing = routing;
  const a = App.Model.createNode('process', 0, 0), b = App.Model.createNode('process', bx, by);
  const e = App.Model.createEdge(a.id, b.id, 'flow', Object.assign({ points }, sides || {}));
  tab.nodes.push(a, b); tab.edges.push(e);
  return { tab, e, g: () => App.Geo.computeEdges(tab).get(e.id) };
}
const hasPt = (pts, q) => pts.some((p) => Math.abs(p.x - q.x) < 0.01 && Math.abs(p.y - q.y) < 0.01);
test('Bükülme noktası: dik rota noktalardan geçer ve hep dik kalır', () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 16807) % 2147483647; return Math.round(((seed / 2147483647) - 0.5) * n); };
  const SIDES = App.Geo.SIDES;
  for (let k = 0; k < 400; k++) {
    const pts = Array.from({ length: 1 + (k % 3) }, () => ({ x: rnd(800), y: rnd(800) }));
    const { g } = bendTab('orthogonal', rnd(600), rnd(600), pts, { fromSide: SIDES[k % 4], toSide: SIDES[(k >> 2) % 4] });
    const v = g();
    for (let i = 1; i < v.pts.length; i++) {
      const p = v.pts[i - 1], q = v.pts[i];
      assert.ok(Math.abs(p.x - q.x) < 0.01 || Math.abs(p.y - q.y) < 0.01, 'eğik parça ' + JSON.stringify([p, q]));
    }
    for (const w of pts) assert.ok(App.Geo.projectOnPoly(v.pts, w).d < 0.01, 'nokta rotada değil');
    assert.ok(hasPt(v.pts, v.start) && hasPt(v.pts, v.end));
    // hedefe dışarıdan girer (ok başı ters dönmez)
    const D = App.Geo.DIR[v.toSide];
    assert.ok(Math.abs(v.endDir.x + D.x) < 1e-6 && Math.abs(v.endDir.y + D.y) < 1e-6, 'hedefe ters yönden giriş');
  }
});
test('Bükülme noktası: düz ve eğri rotalar noktalardan geçer', () => {
  const pts = [{ x: 300, y: -100 }, { x: 320, y: 260 }];
  const s = bendTab('straight', 500, 200, pts).g();
  assert.deepStrictEqual(plain(s.pts.slice(1, -1)), pts);
  const c = bendTab('curved', 500, 200, pts).g();
  for (const w of pts) assert.ok(hasPt(c.pts, w));
  assert.ok(!/NaN/.test(c.d) && (c.d.match(/C/g) || []).length === 3);
  // noktalar tuvalde çizilir, dışa aktarımda çizilmez
  const { tab } = bendTab('orthogonal', 500, 200, pts);
  assert.strictEqual((App.Render.renderTab(tab, App.Theme.themes.dark, { live: true }).edges.match(/edge-wp/g) || []).length, 2);
  assert.ok(!/edge-wp/.test(App.Render.renderTab(tab, App.Theme.themes.dark, {}).edges));
});
test('Bükülme noktası: ekleme sırası çizgi boyunca konuma göre', () => {
  const pts = [{ x: 300, y: 30 }, { x: 300, y: 330 }];
  const v = bendTab('orthogonal', 600, 300, pts).g();
  assert.strictEqual(App.Geo.bendInsertIndex(v.pts, pts, { x: 200, y: 30 }), 0);
  assert.strictEqual(App.Geo.bendInsertIndex(v.pts, pts, { x: 300, y: 200 }), 1);
  assert.strictEqual(App.Geo.bendInsertIndex(v.pts, pts, { x: 450, y: 330 }), 2);
  assert.strictEqual(App.Geo.bendInsertIndex(v.pts, [], { x: 450, y: 330 }), 0);
});
test('Bükülme noktası: yapıştırınca noktalar da kayar', () => {
  const { tab } = bendTab('orthogonal', 400, 0, [{ x: 200, y: 100 }]);
  const res = App.Store.insertFragment({ nodes: plain(tab.nodes), edges: plain(tab.edges), offset: { x: 20, y: 20 } }, App.Model.newTab('x'));
  assert.deepStrictEqual(plain(res.edges[0].points), [{ x: 220, y: 120 }]);
});
test('Yerleşim: çakışma yok', () => {
  const types = App.CSharp.parseSources([SRC]);
  const frag = App.CSharp.buildDiagram(types);
  App.Layout.layered(frag.nodes, frag.edges, { reverse: new Set(['inheritance', 'realization']) });
  const bs = frag.nodes.map(App.Geo.bounds);
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const a = bs[i], b = bs[j];
    const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    assert.ok(!overlap, 'çakışma: ' + frag.nodes[i].name + ' / ' + frag.nodes[j].name);
  }
  // kalıtımda ebeveyn üstte
  const by = new Map(frag.nodes.map((n) => [n.name, n]));
  assert.ok(by.get('IDamageable').y < by.get('Player').y);
});
test('Yerleşim: döngülü akış', () => {
  const frag = App.Templates.byId('lifecycle').build();
  App.Layout.layered(frag.nodes, frag.edges, {});
  assert.ok(frag.nodes.every((n) => isFinite(n.x) && isFinite(n.y)));
});

/* ---------- Model ---------- */
test('Store: geri al / yinele', () => {
  const S = App.Store;
  S.load(App.Model.newDoc());
  S.mutate(() => S.tab.nodes.push(App.Model.createNode('process', 0, 0)));
  S.mutate(() => { S.tab.nodes[0].text = 'x'; });
  assert.strictEqual(S.tab.nodes[0].text, 'x');
  S.undo();
  assert.strictEqual(S.tab.nodes[0].text, App.UML.SHAPES.process.label);
  S.undo();
  assert.strictEqual(S.tab.nodes.length, 0);
  S.redo(); S.redo();
  assert.strictEqual(S.tab.nodes[0].text, 'x');
  // görünüm değişikliği geri alma kaydı oluşturmaz
  S.begin(); S.tab.view.x = 999; assert.strictEqual(S.end(), false);
});
test('normalize: bozuk kenarları ayıklar', () => {
  const d = App.Model.normalize({ tabs: [{ nodes: [{ id: 'a', type: 'process' }], edges: [{ id: 'e', from: 'a', to: 'zz', type: 'flow' }] }] });
  assert.strictEqual(d.tabs[0].edges.length, 0);
  assert.strictEqual(d.tabs[0].nodes[0].w, 160);
});

/* ---------- Zip ---------- */
test('Zip: geçerli imzalar ve CRC', () => {
  const bytes = App.Zip.build([{ name: 'a.txt', data: 'hello' }, { name: 'Editor/b.cs', data: 'ğüş' }]);
  const dv = new DataView(bytes.buffer);
  assert.strictEqual(dv.getUint32(0, true), 0x04034b50);
  assert.strictEqual(dv.getUint32(14, true), 0x3610a686); // crc32("hello")
  const eocd = bytes.length - 22;
  assert.strictEqual(dv.getUint32(eocd, true), 0x06054b50);
  assert.strictEqual(dv.getUint16(eocd + 10, true), 2);
});

/* ---------- Oyun diyalogları ---------- */
const DL = App.Dialogue;
function dialogueDoc(templateId) {
  const doc = App.Model.newDoc('d');
  const tab = App.Model.newTab('t', 'dialogue');
  doc.tabs = [tab]; doc.activeTab = tab.id;
  App.Store.load(doc);
  const frag = App.Templates.byId(templateId).build();
  App.Layout.layered(frag.nodes, frag.edges, {});
  App.Store.mutate(() => { App.Store.insertFragment(frag); DL.mergeRegistry(App.Store.doc, frag); });
  return App.Store.doc;
}
test('Diyalog: koşul ifadeleri', () => {
  const v = { gold: 40, hasKey: true, name: 'Arin', stage: 2 };
  const ev = (s) => DL.test(s, v);
  assert.strictEqual(ev('gold >= 40').value, true);
  assert.strictEqual(ev('gold > 40 or hasKey').value, true);
  assert.strictEqual(ev('not hasKey').value, false);
  assert.strictEqual(ev('!(gold < 10) && name == "Arin"').value, true);
  assert.strictEqual(ev('stage * 10 + 5 == 25').value, true);
  assert.strictEqual(ev('unknownFlag').value, false);
  assert.strictEqual(ev('unknownFlag == false').value, true);
  assert.ok(ev('gold = 5').error);
  assert.ok(ev('gold >= ').error);
  assert.ok(ev('(gold > 1').error);
  assert.deepStrictEqual(plain(DL.check('a.b > c and d').vars), ['a.b', 'c', 'd']);
});
test('Diyalog: eylem satırları', () => {
  const a = plain(DL.parseActions('gold -= 50\n// yorum\nhasSword = true\nvisits++\n@give_item steel_sword 1\n@say("hello there", 2)\ngold == 3'));
  assert.strictEqual(a.length, 6);
  assert.deepStrictEqual([a[0].type, a[0].variable, a[0].op, a[0].value], ['set', 'gold', '-=', '50']);
  assert.deepStrictEqual([a[2].op, a[2].value], ['+=', '1']);
  assert.deepStrictEqual([a[3].name, a[3].args], ['give_item', ['steel_sword', '1']]);
  assert.deepStrictEqual(a[4].args, ['hello there', '2']);
  assert.ok(a[5].error && a[5].line === 7);
});
test('Diyalog: şablonlar sorunsuz, dışa aktarım bağlantıları tutarlı', () => {
  for (const id of ['dlgGreeting', 'dlgShop', 'dlgQuest', 'dlgOnce']) {
    const doc = dialogueDoc(id);
    const issues = DL.validate(doc);
    assert.deepStrictEqual(plain(issues.filter((i) => i.level === 'error')), [], id);
    const data = DL.exportData(doc);
    assert.strictEqual(data.format, 'umlstudio-dialogue');
    assert.strictEqual(data.dialogues.length, 1);
    const d = data.dialogues[0];
    const ids = new Set(d.nodes.map((n) => n.id));
    assert.ok(ids.has(d.start), id + ' start');
    for (const n of d.nodes) {
      const refs = [n.next, n.ifTrue, n.ifFalse].concat((n.options || []).map((o) => o.next)).filter((x) => x != null);
      for (const r of refs) assert.ok(ids.has(r), id + ': ' + n.type + ' -> ' + r);
      assert.ok(['line', 'choice', 'condition', 'action', 'jump', 'end'].includes(n.type));
    }
    // JsonUtility uyumu: değişken varsayılanları metin
    for (const v of data.variables) assert.strictEqual(typeof v.defaultValue, 'string');
  }
});
test('Diyalog: oynatıcı koşulları ve eylemleri uygular', () => {
  const doc = dialogueDoc('dlgShop');
  const r = new DL.Runner(doc);
  let res = r.run(DL.allStarts(doc)[0]);
  assert.strictEqual(res.stop.kind, 'line');
  assert.ok(/40/.test(res.stop.text), 'metindeki {gold} doldurulur');
  res = r.run(res.stop.next);
  assert.strictEqual(res.stop.kind, 'choice');
  assert.deepStrictEqual(plain(res.stop.options.map((o) => o.available)), [false, true]);
  r.vars.gold = 120;
  res = r.run({ tab: res.stop.tab, node: res.stop.node });
  assert.deepStrictEqual(plain(res.stop.options.map((o) => o.available)), [true, true]);
  res = r.run(r.choose(res.stop.options[0]));
  assert.strictEqual(r.vars.gold, 70);
  assert.strictEqual(r.vars.hasSword, true);
  assert.ok(res.log.some((l) => l.event && /give_item/.test(l.text)));
  res = r.run(res.stop.next);
  assert.strictEqual(res.stop.kind, 'end');
  assert.strictEqual(res.stop.result, 'bought_sword');
});
test('Diyalog: bir kez gösterilen seçenek ve döngü', () => {
  const doc = dialogueDoc('dlgGreeting');
  const r = new DL.Runner(doc);
  let res = r.run(DL.allStarts(doc)[0]);
  res = r.run(res.stop.next);
  const once = res.stop.options[1];
  assert.ok(once.limit === 1 && once.available);
  res = r.run(r.choose(once));            // muhafız cevap verir
  res = r.run(res.stop.next);             // seçime geri döner
  assert.strictEqual(res.stop.kind, 'choice');
  assert.strictEqual(res.stop.options[1].available, false);
});
test('Diyalog: seçenek N kez seçildikten sonra gizlenir; eski "once" = 1', () => {
  const doc = dialogueDoc('dlgGreeting');
  const ch = doc.tabs[0].nodes.find((n) => n.type === 'dlgChoice');
  ch.options[1].maxPicks = 3;
  const r = new DL.Runner(doc);
  let res = r.run(DL.allStarts(doc)[0]);
  res = r.run(res.stop.next);
  for (let k = 0; k < 3; k++) {
    const o = res.stop.options[1];
    assert.ok(o.available, 'seçim ' + (k + 1));
    assert.strictEqual(o.left, 3 - k);
    res = r.run(r.run(r.choose(o)).stop.next);
    assert.strictEqual(res.stop.kind, 'choice');
  }
  assert.strictEqual(res.stop.options[1].available, false);
  assert.strictEqual(DL.pickLimit({ once: true }), 1);
  assert.strictEqual(DL.pickLimit({ maxPicks: '0' }), 0);
  const d = App.Model.normalize({ tabs: [{ nodes: [{ id: 'a', type: 'dlgChoice', options: [{ id: 'o', text: 'x', once: true }] }], edges: [] }] });
  assert.deepStrictEqual(plain(d.tabs[0].nodes[0].options[0]), { id: 'o', text: 'x', cond: '', maxPicks: 1 });
  const opt = DL.exportData(doc).dialogues[0].nodes.find((n) => n.type === 'choice').options[1];
  assert.strictEqual(opt.maxPicks, 3);
  assert.ok(!('once' in opt));
});
test('Diyalog: Unity için sade JSON', () => {
  for (const id of ['dlgGreeting', 'dlgShop', 'dlgQuest', 'dlgOnce']) {
    const doc = dialogueDoc(id);
    const full = DL.exportData(doc), data = DL.exportUnity(doc);
    const text = JSON.stringify(data);
    assert.ok(!/#[0-9a-f]{6}|"color"|"format"|"characters"|"emotion"|"audio"|"tags"|"options"/i.test(text), id + ': ' + text);
    assert.deepStrictEqual(Object.keys(data).filter((k) => k !== 'variables'), ['dialogues']);
    assert.strictEqual(!!data.variables, full.variables.length > 0);
    const d = data.dialogues[0];
    const ids = new Set(d.nodes.map((n) => n.id));
    assert.ok(ids.has(d.start));
    assert.strictEqual(d.nodes.length, full.dialogues[0].nodes.length);
    for (const n of d.nodes) {
      for (const v of Object.values(n)) assert.ok(v !== null && v !== '', id + ': boş alan yazılmaz');
      const refs = [n.next, n.ifTrue, n.ifFalse].concat((n.choices || []).map((c) => c.next)).filter((x) => x != null);
      for (const ref of refs) assert.ok(ids.has(ref), id + ' -> ' + ref);
      if (n.type === 'line' && n.speaker) assert.ok(DL.reg(doc).characters.some((c) => c.name === n.speaker), 'konuşmacı adıyla');
    }
  }
  const cs = DL.csharpUnityModel();
  for (const k of ['class DialogueDatabase', 'public DialogueChoice[] choices', 'public int maxPicks']) assert.ok(cs.includes(k), k);
  assert.ok(!/[^\x00-\x7F]/.test(cs), 'C# dosyası ASCII');
});
test('Diyalog: doğrulama hataları bulur', () => {
  const doc = dialogueDoc('dlgQuest');
  const tab = doc.tabs[0];
  const br = tab.nodes.find((n) => n.type === 'dlgBranch');
  const ch = tab.nodes.find((n) => n.type === 'dlgChoice');
  br.cond = 'wolfQuest = 1';
  ch.options.push(DL.newOption('x'));
  tab.nodes.find((n) => n.type === 'dlgLine').speaker = 'nobody';
  const msgs = DL.validate(doc).map((i) => i.level + ':' + i.msg).join('\n');
  assert.ok(/error:.*==/.test(msgs), msgs);
  assert.ok(/error:Option 3 is not connected/.test(msgs), msgs);
  assert.ok(/warn:Unknown character: nobody/.test(msgs), msgs);
});
test('Diyalog: bağlantı senkronu seçenek / dal atar', () => {
  const tab = App.Model.newTab('t', 'dialogue');
  const c = App.Model.createNode('dlgChoice', 0, 0), b = App.Model.createNode('dlgBranch', 0, 0), l = App.Model.createNode('dlgLine', 0, 0);
  tab.nodes.push(c, b, l);
  const e1 = App.Model.createEdge(c.id, l.id, 'flow'), e2 = App.Model.createEdge(c.id, b.id, 'flow');
  const e3 = App.Model.createEdge(b.id, l.id, 'flow'), e4 = App.Model.createEdge(b.id, c.id, 'flow');
  tab.edges.push(e1, e2, e3, e4);
  DL.sync(tab);
  assert.strictEqual(c.options.length, 2);
  assert.notStrictEqual(e1.opt, e2.opt);
  assert.deepStrictEqual([e3.branch, e4.branch], ['true', 'false']);
  // normalize de aynı düzeltmeyi yapar ve sekmeyi diyalog olarak işaretler
  const d = App.Model.normalize({ tabs: [{ nodes: [{ id: 'a', type: 'dlgChoice' }, { id: 'b', type: 'dlgEnd' }], edges: [{ id: 'e', from: 'a', to: 'b', type: 'flow' }] }] });
  assert.strictEqual(d.tabs[0].kind, 'dialogue');
  assert.strictEqual(d.tabs[0].nodes[0].options.length, 1);
  assert.strictEqual(d.tabs[0].edges[0].opt, d.tabs[0].nodes[0].options[0].id);
});
test('Diyalog: kimlik üretimi ve C# modeli', () => {
  assert.strictEqual(DL.slug('Köy Yaşlısı'), 'koy_yaslisi');
  assert.strictEqual(DL.slug('  ', 'x'), 'x');
  const cs = DL.csharpModel();
  for (const k of ['class DialogueDatabase', 'class DialogueNode', 'public string ifTrue', 'public DialogueOption[] options', 'public string defaultValue']) assert.ok(cs.includes(k), k);
  assert.ok(!/[^\x00-\x7F]/.test(cs), 'C# dosyası ASCII');
});

/* ---------- Markdown, kişi kartı, yazı boyutu ---------- */
test('Markdown: satır içi biçimler ve düz metin', () => {
  const r = plain(App.Md.parseInline('a **kalın** *ital* `kod` ~~x~~ snake_case_var'));
  assert.deepStrictEqual(r.map((x) => x.t), ['a ', 'kalın', ' ', 'ital', ' ', 'kod', ' ', 'x', ' snake_case_var']);
  assert.ok(r[1].b && r[3].i && r[5].c && r[7].s);
  assert.strictEqual(App.Md.strip('# Başlık\n**Dur!** *fısıldar*\n- bir\n2. iki\n> söz'), 'Başlık\nDur! fısıldar\n- bir\n2. iki\nsöz');
  assert.strictEqual(App.Md.strip('5 * 3 = 15 ve 2*x'), '5 * 3 = 15 ve 2*x');
  assert.strictEqual(App.Md.strip('\\*yıldız\\*'), '*yıldız*');
  const html = App.Md.toHtml('**a** <b>');
  assert.ok(html.includes('<strong>a</strong>') && html.includes('&lt;b&gt;'), html);
  const L = App.Md.layout('# Başlık\nuzun bir **satır** metni burada kaydırılır', { size: 13, lh: 17, width: 80 });
  assert.ok(L.lines.length >= 3 && L.h > 0);
  assert.ok(!/NaN|undefined/.test(App.Md.render(L, 0, 0, { fill: '#fff', dim: '#999' })));
});
test('Diyalog: Markdown JSON\'a düz metin gider, kişi kartı ve karakter ayrıntıları gitmez', () => {
  const doc = dialogueDoc('dlgShop');
  const tab = doc.tabs[0];
  const line = tab.nodes.find((n) => n.type === 'dlgLine');
  line.text = 'Bu **çelik** kılıç *çok* keskin.';
  const ch = DL.reg(doc).characters[0];
  Object.assign(ch, { role: 'Tüccar', desc: '# Geçmiş\nEski **asker**', props: [{ key: 'Yaş', value: '*52*' }] });
  const card = App.Model.createNode('dlgCard', 900, 0, { charId: ch.id });
  tab.nodes.push(card);
  tab.edges.push(App.Model.createEdge(card.id, line.id, 'flow'));
  const issues = DL.validate(doc);
  assert.ok(!issues.some((i) => i.node === card.id), 'kart kontrol edilmez');
  assert.deepStrictEqual(plain(issues.filter((i) => i.level === 'error')), []);
  const data = DL.exportData(doc);
  const nodes = data.dialogues[0].nodes;
  assert.ok(!nodes.some((n) => n.id === card.id || !n.type));
  assert.strictEqual(nodes.find((n) => n.id === line.id).text, 'Bu çelik kılıç çok keskin.');
  assert.deepStrictEqual(Object.keys(data.characters[0]).sort(), ['color', 'id', 'name']);
  // kart çizilir ve yüksekliği içeriğe göre büyür
  const bare = App.Geo.nodeSize(Object.assign({}, card, { charId: '' })).h;
  assert.ok(App.Geo.nodeSize(card).h > bare);
  const out = App.Render.renderTab(tab, App.Theme.themes.dark, { live: true });
  assert.ok(!/NaN|undefined/.test(out.nodes), 'kart çizimi');
  // karttan çıkan replik o karakterle konuşur
  assert.strictEqual(DL.guessSpeaker(tab, card), ch.id);
  // kimlik değişince kart da izler
  DL.renameCharacter(doc, ch, 'trader');
  assert.strictEqual(card.charId, 'trader');
});
test('Yazı boyutu: şekiller büyür, genişlik sabit kalan düğümler uzar', () => {
  const p = App.Model.createNode('process', 0, 0, { text: 'Kısa' });
  const s13 = App.Geo.nodeSize(p);
  p.fs = 26;
  App.Geo.fitText(p);
  assert.strictEqual(App.Geo.nodeSize(p).w, s13.w);
  assert.ok(p.h >= s13.h);
  const cls = App.Model.createNode('class', 0, 0, { name: 'Player', attributes: '- speed : float' });
  const c13 = App.Geo.nodeSize(cls);
  cls.fs = 26;
  const c26 = App.Geo.nodeSize(cls);
  assert.ok(Math.abs(c26.w - c13.w * 2) < 1 && Math.abs(c26.h - c13.h * 2) < 1, JSON.stringify([c13, c26]));
  const ln = App.Model.createNode('dlgLine', 0, 0, { text: 'Uzun bir replik metni buraya yazıldı ve satırlara bölünür.' });
  const l13 = App.Geo.nodeSize(ln);
  ln.fs = 20;
  const l20 = App.Geo.nodeSize(ln);
  assert.strictEqual(l20.w, l13.w);
  assert.ok(l20.h > l13.h);
  const tab = App.Model.newTab('t');
  tab.nodes.push(p, cls, ln);
  const out = App.Render.renderTab(tab, App.Theme.themes.dark, {});
  assert.strictEqual((out.nodes.match(/transform="matrix\(2,0,0,2/g) || []).length, 2);
  // normalize geçersiz boyutları atar
  const d = App.Model.normalize({ tabs: [{ fontSize: 'x', nodes: [{ id: 'a', type: 'process', fs: 500 }, { id: 'b', type: 'note', fs: '18' }], edges: [] }] });
  assert.strictEqual(d.tabs[0].fontSize, undefined);
  assert.strictEqual(d.tabs[0].nodes[0].fs, undefined);
  assert.strictEqual(d.tabs[0].nodes[1].fs, 18);
});
test('Yazı boyutu: sekmeye yeni eklenen şekil sekme boyutunu alır', () => {
  const S = App.Store;
  S.load(App.Model.newDoc());
  S.mutate(() => { S.tab.fontSize = 18; });
  S.mutate(() => { S.tab.nodes.push(App.Model.createNode('process', 0, 0)); });
  assert.strictEqual(S.tab.nodes[0].fs, 18);
});
test('Karakter kaydı: ayrıntılar temizlenir, geçersiz portre atılır', () => {
  const c = DL.cleanCharacter({ id: 'a', name: 'A', role: 'R', desc: 'D', props: [{ key: 'k', value: 1 }, null], portrait: 'javascript:alert(1)' }, 0);
  assert.deepStrictEqual(plain(c.props), [{ key: 'k', value: '1' }]);
  assert.strictEqual(c.portrait, undefined);
  assert.ok(DL.cleanCharacter({ id: 'b', portrait: 'data:image/jpeg;base64,AAAA' }).portrait);
});

test('Karakter kartı: ayrı belge yalnızca seçilen kişiyi ve tüm kart bilgilerini taşır', () => {
  const doc = dialogueDoc('dlgShop');
  const c = DL.reg(doc).characters[0];
  Object.assign(c, { name: 'Güneş', role: 'Gezgin', portrait: 'data:image/jpeg;base64,AAAA',
    desc: '**İz** sürer.', props: [{ key: 'Şehir', value: 'İzmir' }] });
  const before = JSON.stringify(doc);
  const out = App.Model.normalize(plain(App.CharacterExport.cardDocument([c])));
  assert.deepStrictEqual(plain(out.dialogue.characters), [plain(c)]);
  assert.strictEqual(out.dialogue.variables.length, 0);
  assert.strictEqual(out.tabs.length, 1);
  assert.strictEqual(out.tabs[0].nodes.length, 1);
  assert.strictEqual(out.tabs[0].nodes[0].type, 'dlgCard');
  assert.strictEqual(out.tabs[0].nodes[0].charId, c.id);
  assert.strictEqual(out.tabs[0].edges.length, 0);
  assert.strictEqual(JSON.stringify(doc), before);
});

test('Karakter kartı: sahneden bağımsız görselde açıklama ve özellikler gizlenebilir', () => {
  const doc = dialogueDoc('dlgShop');
  const c = DL.reg(doc).characters[0];
  Object.assign(c, { name: 'Ada <A>', desc: 'Gizli geçmiş', props: [{ key: 'Yaş', value: 'Yirmi' }] });
  const before = JSON.stringify(doc);
  for (const desc of [true, false]) for (const props of [true, false]) {
    const { svg } = App.CharacterExport.picture(c, { theme: 'dark', transparent: true, desc, props });
    assert(svg.includes('Ada &lt;A&gt;'));
    assert.strictEqual(svg.includes('Gizli geçmiş'), desc);
    assert.strictEqual(svg.includes('Yirmi'), props);
    assert.strictEqual((svg.match(/class="node"/g) || []).length, 1);
  }
  assert.strictEqual(JSON.stringify(doc), before);
});

test('Karakter kartları: aynı adlar ZIP içinde benzersiz dosyalara yazılır', () => {
  const cards = [{ id: 'a', name: 'Bir/İki' }, { id: 'A', name: 'Bir/İki' }];
  const names = cards.map((c, i) => App.CharacterExport.fileName(c, 'svg', i));
  assert(names.every(name => !name.includes('/') && name.endsWith('.svg')));
  assert.notStrictEqual(names[0].toLowerCase(), names[1].toLowerCase());
  const out = App.CharacterExport.cardDocument(cards);
  assert.deepStrictEqual(plain(out.tabs[0].nodes.map(n => n.charId)), ['a', 'A']);
});

test('Diyalog: karakter özellikleri koşullarda ve metinde değişken olarak', () => {
  const doc = dialogueDoc('dlgShop');
  const tab = doc.tabs[0];
  const ch = DL.reg(doc).characters[0];
  ch.props = [{ key: 'Yaş', value: '52' }, { key: 'Güven', value: 'true' }, { key: 'Meslek', value: '**tüccar**' }, { key: '', value: 'x' }];
  const cv = plain(DL.charVars(doc));
  assert.deepStrictEqual(cv.map((v) => [v.name, v.type, v.value]), [[ch.id + '.yas', 'number', '52'], [ch.id + '.guven', 'bool', 'true'], [ch.id + '.meslek', 'string', 'tüccar']]);
  const line = tab.nodes.find((n) => n.type === 'dlgLine');
  line.text = '{' + ch.id + '.meslek} yaşı {' + ch.id + '.yas}';
  tab.nodes.find((n) => n.type === 'dlgChoice').options[1].cond = ch.id + '.guven and ' + ch.id + '.yas > 50';
  assert.ok(!DL.validate(doc).some((i) => /Undeclared|Tanımsız/.test(i.msg)), 'özellik adları tanımlı sayılır');
  const r = new DL.Runner(doc);
  let res = r.run(DL.allStarts(doc)[0]);
  assert.strictEqual(res.stop.text, 'tüccar yaşı 52');
  res = r.run(res.stop.next);
  assert.strictEqual(res.stop.options[1].available, true);
  r.vars[ch.id + '.yas'] = 30;
  res = r.run({ tab: res.stop.tab, node: res.stop.node });
  assert.strictEqual(res.stop.options[1].available, false);
  // yalnızca kullanılan özellikler oyuna değişken olarak gider
  const vars = DL.exportData(doc).variables.map((v) => v.name);
  assert.ok(vars.includes(ch.id + '.yas') && vars.includes(ch.id + '.guven') && vars.includes(ch.id + '.meslek'));
  ch.props.push({ key: 'Korku', value: 'karanlık' });
  assert.ok(!DL.exportData(doc).variables.some((v) => v.name === ch.id + '.korku'));
  assert.ok(DL.exportUnity(doc).variables.some((v) => v.name === ch.id + '.yas' && v.value === '52'));
});
test('Diyalog: karakter sayfaları ayrı dışa aktarılır', () => {
  const doc = dialogueDoc('dlgShop');
  const shop = doc.tabs[0];
  const merchant = DL.reg(doc).characters[0];
  const guard = DL.addCharacter(doc, 'Muhafız');
  shop.owner = merchant.id;
  // muhafızın sayfası
  const t2 = App.Model.newTab('Muhafız', 'dialogue');
  t2.owner = guard.id;
  const frag = DL.pageStarter(guard);
  DL.prepareInsert(doc, frag);
  App.Store.insertFragment(frag, t2);
  doc.tabs.push(t2);
  assert.deepStrictEqual(plain(DL.pagesOf(doc, guard.id).map((t) => t.id)), [t2.id]);
  const all = DL.exportData(doc);
  assert.strictEqual(all.dialogues.length, 2);
  assert.deepStrictEqual(plain(all.dialogues.map((d) => d.character)), [merchant.id, guard.id]);
  const g = DL.exportData(doc, { owner: guard.id });
  assert.strictEqual(g.dialogues.length, 1);
  assert.deepStrictEqual(plain(g.characters.map((c) => c.id)), [guard.id], 'yalnızca bu sayfada geçen karakterler');
  assert.strictEqual(g.dialogues[0].nodes[0].speaker, guard.id);
  const u = DL.exportUnity(doc, { tabId: shop.id });
  assert.strictEqual(u.dialogues.length, 1);
  assert.strictEqual(u.dialogues[0].character, merchant.name);
  assert.deepStrictEqual(plain(Object.keys(u.dialogues[0])), ['id', 'title', 'character', 'start', 'nodes']);
  // kimlik değişince sayfa izler; karakter silinince sayfa sahipsiz kalır
  DL.renameCharacter(doc, guard, 'guard');
  assert.strictEqual(t2.owner, 'guard');
  DL.removeCharacter(doc, guard);
  assert.ok(!('owner' in t2));
  // normalize: sahip yalnızca diyalog sekmelerinde kalır
  const d = App.Model.normalize({ tabs: [{ name: 'a', owner: 'x', nodes: [], edges: [] }, { name: 'b', kind: 'dialogue', owner: 'y', nodes: [], edges: [] }] });
  assert.ok(!('owner' in d.tabs[0]));
  assert.strictEqual(d.tabs[1].owner, 'y');
  for (const k of ['public string character;']) assert.ok(DL.csharpModel().includes(k) && DL.csharpUnityModel().includes(k), k);
});

/* ---------- Kapalı sekmeler ---------- */
test('Kapalı sekme: belgede kalır, geri alma görüntüsüne girmez, geçince yeniden açılır', () => {
  const { Model, Store } = App;
  const d = Model.newDoc('X');
  const b = Model.newTab('B'), c = Model.newTab('C');
  d.tabs.push(b, c);
  b.closed = true; c.closed = 'evet';
  const n = Model.normalize(plain(d));
  assert.strictEqual(n.tabs[1].closed, true);
  assert.strictEqual(n.tabs[2].closed, undefined);
  // etkin sekme kapalıysa açık bir sekme seçilir; hepsi kapalıysa etkin olan yeniden açılır
  const all = plain(n); all.tabs.forEach((t) => { t.closed = true; }); all.activeTab = all.tabs[2].id;
  const m = Model.normalize(all);
  assert.strictEqual(m.activeTab, m.tabs[2].id); assert.ok(!m.tabs[2].closed); assert.ok(m.tabs[0].closed);
  Store.load(n);
  assert.ok(!Store.serialize().includes('"closed"'));
  // kapatma geri alınmaz; geri almadan sonra kapalı kalır
  Store.mutate(() => { Store.doc.tabs[0].name = 'A2'; });
  Store.undo();
  assert.strictEqual(Store.doc.tabs[1].closed, true);
  Store.setActiveTab(Store.doc.tabs[1].id);
  assert.ok(!Store.doc.tabs[1].closed);
});
test('Sıralama: moveInArray önüne / arkasına taşır', () => {
  const mv = (arr, a, b, after) => { App.U.moveInArray(arr, a, b, after); return arr.join(''); };
  assert.strictEqual(mv(['a', 'b', 'c', 'd'], 'a', 'c', true), 'bcad');
  assert.strictEqual(mv(['a', 'b', 'c', 'd'], 'd', 'a', false), 'dabc');
  assert.strictEqual(mv(['a', 'b', 'c', 'd'], 'b', 'c', false), 'abcd');
});

/* ---------- Çeviri (i18n) ---------- */
const { collect } = require('./i18n-keys');
const EN = App.I18n.DICTS.en;
test('i18n: koddaki her anahtarın İngilizce karşılığı var', () => {
  const missing = [...collect()].filter(([k]) => !Object.prototype.hasOwnProperty.call(EN, k)).map(([k, w]) => `${w}: ${JSON.stringify(k)}`);
  assert.deepStrictEqual(missing, [], 'eksik çeviriler:\n' + missing.join('\n'));
});
test('i18n: sözlükte kullanılmayan anahtar yok', () => {
  const used = collect();
  const unused = Object.keys(EN).filter((k) => !used.has(k));
  assert.deepStrictEqual(unused, [], 'kullanılmayan:\n' + unused.join('\n'));
});
test('i18n: yer tutucular ({...}) çeviride korunuyor', () => {
  const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
  const bad = Object.entries(EN).filter(([k, v]) => ph(k) !== ph(v) && /\{\w+\}/.test(k + v) && !/[{}]\s*$|\{(abstract|static|override|virtual)\}|Koşul\?|class Dog/.test(k)).map(([k]) => k);
  assert.deepStrictEqual(bad, []);
});
test('i18n: biçimlendirme işaretleri (** ve `) korunuyor', () => {
  const marks = (s) => [(s.match(/\*\*/g) || []).length, (s.match(/`/g) || []).length].join('/');
  const bad = Object.entries(EN).filter(([k, v]) => marks(k) !== marks(v)).map(([k]) => k);
  assert.deepStrictEqual(bad, []);
});
test('i18n: sistem dili algılama (tr -> Türkçe, diğerleri -> İngilizce)', () => {
  const detect = (language) => {
    const c = { console, globalThis: null, navigator: { language } };
    c.globalThis = c;
    vm.createContext(c);
    vm.runInContext(fs.readFileSync(path.join(root, 'i18n.js'), 'utf8'), c);
    return c.App.I18n.lang;
  };
  assert.strictEqual(detect('tr-TR'), 'tr');
  assert.strictEqual(detect('tr'), 'tr');
  assert.strictEqual(detect('en-US'), 'en');
  assert.strictEqual(detect('de-DE'), 'en');
  assert.strictEqual(detect(''), 'en');
});
test('i18n: parametre doldurma ve Türkçe mod', () => {
  assert.strictEqual(App.$t('{n} seçili', { n: 3 }), '3 selected');
  App.I18n._use('tr');
  assert.strictEqual(App.$t('{n} seçili', { n: 3 }), '3 seçili');
  App.I18n._use('en');
});
test('i18n: kodda $t() dışında kalmış Türkçe metin yok', () => {
  const offenders = [];
  for (const f of fs.readdirSync(root)) {
    if (!f.endsWith('.js') || f === 'i18n.js') continue;
    const raw = fs.readFileSync(path.join(root, f), 'utf8');
    const rawLines = raw.split('\n');
    const src = raw
      .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
      .replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
    const re = /(['"`])((?:(?!\1)[^\\\n]|\\.)*?[çğıöşüÇĞİÖŞÜ](?:(?!\1)[^\\\n]|\\.)*)\1/g;
    let m;
    while ((m = re.exec(src))) {
      const before = src.slice(Math.max(0, m.index - 4), m.index);
      if (/\$t\(\s*$/.test(before)) continue;
      // `...${$t('...')}...` gibi şablon dizelerinde Türkçe yalnızca $t() içindeyse sorun yok
      if (m[1] === '`' && !/[çğıöşüÇĞİÖŞÜ]/.test(m[2].replace(/\$t\(\s*'(?:[^'\\]|\\.)*'/g, ''))) continue;
      const line = src.slice(0, m.index).split('\n').length;
      if (/i18n-ok/.test(rawLines[line - 1])) continue; // bilinçli istisna
      offenders.push(`${f}:${line}: ${m[0].slice(0, 60)}`);
    }
  }
  assert.deepStrictEqual(offenders, [], offenders.join('\n'));
});

console.log(`\n${passed} geçti, ${failed} başarısız`);
process.exit(failed ? 1 : 0);
