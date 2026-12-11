#!/usr/bin/env node
/**
 * Проверка контракта с НАСТОЯЩИМ реестром навыков DSH.
 *
 * Тест монтирует пакет `@deepseek-ai/dsh-skill` в песочнице и регистрирует
 * провайдера плагина, затем вызывает `list()`, `snapshot()` и `get()` так, как
 * это делает загрузчик навыка. Именно этот путь падал с
 * «Cannot read properties of undefined (reading 'modelInvocable')», когда
 * провайдер не возвращал `invocation`.
 *
 * Требует переменную DSH_INSTALL_DIR (каталог пакета @deepseek-ai/dsh).
 * Запуск: node scripts/test-registry.mjs
 */

import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
// Якорь — общий node_modules установки DSH: там хостится и cordis, и dsh-skill.
const anchor = process.env.DSH_NODE_MODULES
  ?? (process.env.DSH_INSTALL_DIR === undefined
    ? undefined
    : resolve(process.env.DSH_INSTALL_DIR, '..', '..'))
if (anchor === undefined) {
  console.error('DSH_NODE_MODULES (или DSH_INSTALL_DIR) не задан — тест пропущен.')
  process.exit(0)
}

const failures = []
function check(label, condition, detail) {
  if (condition) {
    console.log(`  ok   ${label}`)
    return
  }
  console.log(` FAIL  ${label}${detail === undefined ? '' : `: ${detail}`}`)
  failures.push(label)
}

/** Разрешить пакет из установки DSH. */
async function load(name) {
  const { createRequire } = await import('node:module')
  const require = createRequire(join(anchor, 'noop.js'))
  return import(pathToFileURL(require.resolve(name)).href)
}

const { Context } = await load('@deepseek-ai/cordis')
const skillPackage = await load('@deepseek-ai/dsh-skill')
const plugin = await import(pathToFileURL(join(root, 'lib', 'index.js')).href)

check('пакет dsh-skill загружен', typeof skillPackage === 'object')
check('экспортирует плагин skill', typeof skillPackage.apply === 'function' || typeof skillPackage.default === 'function')

// Корневой контекст с сервисом skills, как в реальном хосте.
const ctx = new Context()
const warnings = []
ctx.logger.warn = (...args) => { warnings.push(args.join(' ')) }

const skillPlugin = skillPackage.apply ?? skillPackage.default
await ctx.plugin(skillPlugin, {})
check('сервис ctx.skills доступен', ctx.get('skills') !== undefined)

await ctx.plugin(plugin, {})

const skills = ctx.get('skills')

// 1. Каталог: именно здесь не хватало invocation.
let summaries
try {
  summaries = await skills.list({})
  check('list() не бросил исключение', true)
} catch (error) {
  check('list() не бросил исключение', false, error.message)
  summaries = []
}

check('каталог содержит навык', summaries.length === 1, String(summaries.length))
const summary = summaries[0]
check('summary.invocation присутствует', summary?.invocation !== undefined)
check('summary.invocation.modelInvocable === true', summary?.invocation?.modelInvocable === true, String(summary?.invocation?.modelInvocable))
check('summary.invocation.userInvocable === true', summary?.invocation?.userInvocable === true, String(summary?.invocation?.userInvocable))
check('summary.provider', summary?.provider === 'dsh-1c-v8std-standards', summary?.provider)
check('summary.source', summary?.source === 'bundled', summary?.source)
check('summary.resourceBase — каталог', summary?.resourceBase?.kind === 'directory')

// 2. Ровно то чтение, которое падало в реальном хосте.
try {
  const modelInvocable = summary.invocation.modelInvocable
  check('чтение invocation.modelInvocable работает', modelInvocable === true)
} catch (error) {
  check('чтение invocation.modelInvocable работает', false, error.message)
}

// 3. snapshot(): путь, которым пользуется загрузчик навыка.
try {
  const snapshot = await skills.snapshot({})
  check('snapshot() не бросил исключение', true)
  check('snapshot видит навык', snapshot.skills.length === 1, String(snapshot.skills.length))
} catch (error) {
  check('snapshot() не бросил исключение', false, error.message)
}

// 4. Загрузка тела по имени.
const definition = await skills.get('dsh-1c-v8std-standards', {})
check('get() вернул навык', definition !== undefined)
check('тело содержит карту справочников', definition?.content?.includes('references/queries.md'))
check('определение несёт invocation', definition?.invocation?.modelInvocable === true)
check('определение несёт resourceBase', definition?.resourceBase?.kind === 'directory')

// 5. Неизвестное имя не бросает.
const missing = await skills.get('no-such-skill', {})
check('неизвестное имя даёт undefined', missing === undefined)

// 6. Выгрузка плагина убирает навык из каталога.
for (const fiber of [...ctx.registry.values()]) {
  if (fiber.name?.includes('1c-v8std') || fiber.config?.name?.includes?.('1c-v8std')) await fiber.dispose?.()
}

console.log(`\n${failures.length === 0 ? 'Контракт с реестром соблюдён' : `Провалено проверок: ${failures.length}`}`)
if (warnings.length > 0) console.log(`Предупреждения хоста: ${warnings.length}`)
if (failures.length > 0) process.exit(1)
