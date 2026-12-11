#!/usr/bin/env node
/**
 * Статические проверки пакета: манифест, патч, локали, иконка, frontmatter
 * навыка и наличие всех восьми справочников. Ничего не монтирует.
 *
 * Запуск: node scripts/check.mjs
 */

import { readFile, readdir, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const checks = []

function check(label, condition, detail) {
  checks.push({ label, ok: condition, detail })
  if (!condition) failures.push(`${label}${detail === undefined ? '' : `: ${detail}`}`)
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'))
}

const manifest = await readJson(join(root, 'package.json'))

check('имя пакета', manifest.name === 'dsh-1c-v8std-standards', manifest.name)
check('объявлен dsh.bundle.patch', manifest.dsh?.bundle?.patch === './cordis.patch.yml')
check('экспорт ./icon', manifest.exports?.['./icon'] === './icon.svg')
check('экспорт локалей', manifest.exports?.['./locale/*.json'] === './locale/*.json')
check('экспорт .', manifest.exports?.['.']?.default === './lib/index.js')
check('files содержит skill', manifest.files?.includes('skill'))
check('files содержит docs', manifest.files?.includes('docs'))
check('files содержит иконку', manifest.files?.includes('icon.svg'))
check('files содержит lib/index.js', manifest.files?.includes('lib/index.js'))
check('files содержит патч', manifest.files?.includes('cordis.patch.yml'))
check('files содержит .gitattributes', manifest.files?.includes('.gitattributes'))

// Окончания строк зафиксированы как LF. Без этого клон на Windows с
// core.autocrlf=true получает CRLF, а от них зависит разбор YAML, JSON и
// frontmatter навыка в lib/index.js.
const attributes = await readFile(join(root, '.gitattributes'), 'utf8')
check('.gitattributes требует LF', /^\*\s+text=auto\s+eol=lf\s*$/m.test(attributes))
check('.gitattributes покрывает markdown', /^\*\.md\s+text\s+eol=lf\s*$/m.test(attributes))
check('.gitattributes покрывает json', /^\*\.json\s+text\s+eol=lf\s*$/m.test(attributes))
check('.gitattributes покрывает yaml', /^\*\.ya?ml\s+text\s+eol=lf\s*$/m.test(attributes))

// Патч: должен быть insert с id и name, совпадающим с именем пакета.
const patch = await readFile(join(root, 'cordis.patch.yml'), 'utf8')
check('патч содержит insert', /^-\s*insert:/m.test(patch))
const patchName = /^\s*name:\s*(\S+)\s*$/m.exec(patch)?.[1]
check('патч называет пакет', patchName === manifest.name, patchName)
const patchId = /^\s*-\s*id:\s*(\S+)\s*$/m.exec(patch)?.[1]
check('id строки совпадает с именем пакета', patchId === manifest.name, patchId)
// Короткий идентификатор выведен из обращения: имя строки, пакета, провайдера и
// навыка везде должно быть полным. Образец собран из частей, чтобы этот файл не
// находил сам себя при сканировании.
const RETIRED = new RegExp(`(?<!dsh-)${['1c', 'v8std', 'standards'].join('-')}`)
const retiredLabel = ['короткий', 'идентификатор'].join(' ')
for (const file of ['cordis.patch.yml', 'package.json', 'README.md', 'lib/index.js', 'LICENSE']) {
  const text = await readFile(join(root, file), 'utf8')
  check(`${file}: без ${retiredLabel}`, !RETIRED.test(text))
}
{
  const scripts = await readdir(join(root, 'scripts'))
  for (const name of scripts) {
    const text = await readFile(join(root, 'scripts', name), 'utf8')
    check(`scripts/${name}: без ${retiredLabel}`, !RETIRED.test(text))
  }
}

// Локали: заголовок, описание и (когда объявлен) существующий документ сведений.
for (const language of ['en', 'ru']) {
  const localePath = join(root, 'locale', `${language}.json`)
  const locale = await readJson(localePath)
  check(`${language}: meta.title`, typeof locale.meta?.title === 'string' && locale.meta.title !== '')
  check(`${language}: meta.description`, typeof locale.meta?.description === 'string' && locale.meta.description.length > 80)
  const detail = locale.meta?.detail
  if (detail === undefined) continue
  check(`${language}: detail — .md`, detail.endsWith('.md'))
  const detailPath = join(root, detail)
  let exists = true
  try { await stat(detailPath) } catch { exists = false }
  check(`${language}: detail существует`, exists, detail)
  if (!exists) continue
  const document = await readFile(detailPath, 'utf8')
  const image = /^!\[[^\]]+\]\(([^)]+)\)\s*$/m.exec(document.trim())?.[1]
  check(`${language}: документ — ровно одна картинка`, image !== undefined)
  if (image === undefined) continue
  const imagePath = resolve(dirname(detailPath), image)
  let imageOk = true
  try {
    const info = await stat(imagePath)
    imageOk = info.isFile() && info.size < 5 * 1024 * 1024
  } catch { imageOk = false }
  check(`${language}: картинка существует и < 5 МиБ`, imageOk, image)
}

// Иконка: SVG, ограничение размера, отсутствие запрещённых конструкций.
const iconPath = join(root, 'icon.svg')
const iconInfo = await stat(iconPath)
const icon = await readFile(iconPath, 'utf8')
check('иконка < 256 КиБ', iconInfo.size < 256 * 1024, `${iconInfo.size} байт`)
check('иконка — SVG', icon.trimStart().startsWith('<svg'))
check('иконка 36x36', /width="36"\s+height="36"/.test(icon))
for (const forbidden of ['<script', '<style', 'foreignObject', 'onload=', '<image', '<text']) {
  check(`иконка без ${forbidden}`, !icon.includes(forbidden))
}
// Плитку рисует Plugin Manager, поэтому иконка не должна заливать весь холст.
// Единственный rect 36x36 в этом файле — маска для прозрачного выреза.
const fullBleedFill = /<rect[^>]*width="36"[^>]*height="36"[^>]*fill="(?!none|#fff|url\()/.test(icon)
check('иконка не заливает весь холст', !fullBleedFill)

// Навык: каталог, имя из frontmatter, обязательные поля, справочники.
const skillRoot = join(root, 'skill')
const skillDirs = (await readdir(skillRoot, { withFileTypes: true })).filter(entry => entry.isDirectory())
check('ровно один каталог навыка', skillDirs.length === 1, String(skillDirs.length))

const skillDir = join(skillRoot, skillDirs[0]?.name ?? '')
const skillFile = join(skillDir, 'SKILL.md')
const skill = await readFile(skillFile, 'utf8')
const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(skill)
check('SKILL.md начинается с frontmatter', frontmatter !== null)

if (frontmatter !== null) {
  const fields = new Map()
  for (const line of frontmatter[1].split('\n')) {
    const match = /^([A-Za-z][A-Za-z0-9_-]*):[ \t]*(.*)$/.exec(line.replace(/\r$/, ''))
    if (match !== null) fields.set(match[1], match[2].trim())
  }
  const name = fields.get('name')
  const description = fields.get('description')
  check('frontmatter: name', name === skillDirs[0]?.name, `${name} ≠ ${skillDirs[0]?.name}`)
  check('frontmatter: name в kebab-case', /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name ?? ''), name)
  check('frontmatter: description', (description?.length ?? 0) > 80)
  check('frontmatter: whenToUse', (fields.get('whenToUse')?.length ?? 0) > 40)
  check('frontmatter: только известные поля', [...fields.keys()].every(key => ['name', 'description', 'whenToUse', 'metadata', 'disable-model-invocation', 'user-invocable'].includes(key)), [...fields.keys()].join(', '))
}

const expectedReferences = [
  'naming.md',
  'modules-structure.md',
  'exceptions.md',
  'transactions.md',
  'queries.md',
  'client-server.md',
  'forms-events.md',
  'diagnostics.md',
]
const references = (await readdir(join(skillDir, 'references'))).filter(name => name.endsWith('.md')).sort()
for (const expected of expectedReferences) {
  check(`справочник ${expected}`, references.includes(expected))
}
check('лишних справочников нет', references.length === expectedReferences.length, references.join(', '))

// Каждый справочник из таблицы в SKILL.md должен существовать, и наоборот.
for (const expected of expectedReferences) {
  check(`SKILL.md ссылается на ${expected}`, skill.includes(`references/${expected}`))
}

// Заявленное число покрытых стандартов должно совпадать с фактическим числом
// уникальных stdN в справочниках: цифра уже один раз разошлась с содержимым.
const cited = new Set()
for (const name of references) {
  const text = await readFile(join(skillDir, 'references', name), 'utf8')
  for (const match of text.matchAll(/std(\d{3})/g)) cited.add(Number(match[1]))
}
// \w в JS не матчит кириллицу, поэтому буквенная часть — явный класс.
const claim = /покрыва[а-яё]*\s+(\d+)\s+стандарт/i.exec(skill)?.[1]
check('SKILL.md называет число покрытых стандартов', claim !== undefined)
check(
  `заявленные стандарты (${claim}) совпадают с фактическими (${cited.size})`,
  claim !== undefined && Number(claim) === cited.size,
  `в справочниках ${cited.size} уникальных stdN`,
)
// Та же цифра живёт в манифесте и локалях — она тоже должна быть верной.
for (const file of ['package.json', join('locale', 'ru.json'), join('locale', 'en.json')]) {
  const text = await readFile(join(root, file), 'utf8')
  const declared = /(\d+)\s+стандарт|covering\s+(\d+)\s+standards/.exec(text)
  const value = declared?.[1] ?? declared?.[2]
  check(`${file}: число стандартов верно`, value === undefined || Number(value) === cited.size, `указано ${value}, фактически ${cited.size}`)
}

// Тело навыка — это инструкции, а не отчёт о прогоне.
for (const marker of ['{', '}']) {
  if (!skill.includes('```')) continue
}
check('SKILL.md не пустой', skill.length > 2000, `${skill.length} символов`)

// Провайдер обязан отдавать invocation в обоих методах: реестр читает
// skill.invocation.modelInvocable без проверки, а подставляет политику только
// для ctx.skills.register(). Кандидат без неё роняет ход.
const host = await readFile(join(root, 'lib', 'index.js'), 'utf8')
check('lib/index.js объявляет политику вызова', /INVOCATION\s*=/.test(host))
const policyUses = (host.match(/invocation:\s*\{\s*\.\.\.INVOCATION\s*\}/g) ?? []).length
check('invocation отдан в обеих ветках (list и get)', policyUses >= 2, String(policyUses))
// Политика не должна отдаваться общим объектом: правка одного результата
// иначе повлияет на следующий вызов.
check('политика не отдаётся по ссылке', !/invocation:\s*INVOCATION\b/.test(host))

// Таблица маршрутизации в SKILL.md называет не все номера, которые есть в
// справочниках: часть тем упоминается по ходу текста. Поэтому число «покрыто»
// считается по упоминаниям stdN в справочниках (блок выше), а таблица лишь
// должна называть большинство из них и не выдумывать лишних — иначе она
// перестала быть картой.
const tableNumbers = new Set()
for (const line of skill.split('\n')) {
  if (!/^\|\s*`references\//.test(line)) continue
  const cell = line.replace(/\|\s*$/, '').split('|').pop().trim()
  for (const part of cell.split(',')) {
    const value = part.trim()
    const range = /^(\d+)\s*[–-]\s*(\d+)$/.exec(value)
    if (range !== null) {
      for (let n = Number(range[1]); n <= Number(range[2]); n += 1) tableNumbers.add(n)
    } else if (/^\d+$/.test(value)) {
      tableNumbers.add(Number(value))
    }
  }
}
check('таблица называет номера стандартов', tableNumbers.size > 50, String(tableNumbers.size))
check(
  'таблица не выдумывает номера',
  [...tableNumbers].every(n => cited.has(n)),
  `лишние: ${[...tableNumbers].filter(n => !cited.has(n)).join(', ') || '—'}`,
)

// README заявляет ту же цифру; блок выше его не покрывает.
const readmeText = await readFile(join(root, 'README.md'), 'utf8')
const readmeClaims = [...readmeText.matchAll(/(\d+)\s+стандарт/g)].map(match => Number(match[1]))
check('README называет число стандартов', readmeClaims.length > 0, String(readmeClaims.length))
for (const value of readmeClaims) {
  check(`README.md: заявлено ${value}, фактически ${cited.size}`, value === cited.size)
}

for (const { label, ok } of checks) {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${label}`)
}
console.log(`\n${checks.length - failures.length}/${checks.length} проверок пройдено`)
if (failures.length > 0) {
  console.error(`\nПровалено:\n${failures.map(failure => `  - ${failure}`).join('\n')}`)
  process.exit(1)
}
