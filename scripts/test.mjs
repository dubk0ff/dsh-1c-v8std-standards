#!/usr/bin/env node
/**
 * Монтирует плагин на фейковом контексте Cordis и проверяет его поведение:
 * каталог навыка, загрузку тела, адрес справочников, снятие регистрации.
 *
 * Тест намеренно не поднимает настоящий DSH: он проверяет контракт плагина —
 * `apply(ctx, config)` регистрирует провайдера на `ctx.skills`, провайдер
 * отдаёт кандидата и полное определение, а disposer снимает регистрацию.
 *
 * Запуск: node scripts/test.mjs
 */

import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []

function check(label, condition, detail) {
  if (condition) {
    console.log(`  ok   ${label}`)
    return
  }
  console.log(` FAIL  ${label}${detail === undefined ? '' : `: ${detail}`}`)
  failures.push(label)
}

/** Минимальный фейковый контекст Cordis: `skills`, `logger`, `effect`. */
function fakeContext() {
  const registrations = []
  const warnings = []
  const disposers = []
  return {
    registrations,
    warnings,
    disposers,
    skills: {
      registerProvider(create) {
        const control = { signal: new AbortController().signal, invalidate: () => { invalidations += 1 } }
        let invalidations = 0
        const provider = create(control)
        registrations.push({ provider, control })
        const disposer = () => {
          registrations.pop()
          provider.dispose?.()
        }
        disposers.push(disposer)
        return disposer
      },
    },
    logger: { warn: text => warnings.push(text) },
    effect(callback) {
      const disposer = callback()
      disposers.push(disposer)
      return disposer
    },
    on() {},
    get() { return undefined },
  }
}

const plugin = await import(pathToFileURL(join(root, 'lib', 'index.js')).href)

check('экспортирует apply', typeof plugin.apply === 'function')
check('объявляет inject = [skills]', Array.isArray(plugin.inject) && plugin.inject.includes('skills'))

const ctx = fakeContext()
plugin.apply(ctx, {})
check('зарегистрировал ровно одного провайдера', ctx.registrations.length === 1, String(ctx.registrations.length))

const provider = ctx.registrations[0]?.provider
check('имя провайдера', provider?.name === 'dsh-1c-v8std-standards', provider?.name)

const candidates = await provider.list({})
check('каталог содержит один навык', candidates.length === 1, String(candidates.length))

const candidate = candidates[0]
check('имя навыка', candidate?.name === 'dsh-1c-v8std-standards', candidate?.name)
check('описание непустое', (candidate?.description?.length ?? 0) > 80)
check('whenToUse заполнен', (candidate?.whenToUse?.length ?? 0) > 40)
check('resourceBase — каталог', candidate?.resourceBase?.kind === 'directory')
check('resourceBase указывает на каталог навыка', candidate?.resourceBase?.path === join(root, 'skill', 'dsh-1c-v8std-standards'), candidate?.resourceBase?.path)

// Регрессия: реестр читает skill.invocation.modelInvocable напрямую, а
// validateInvocation() пропускает undefined. Провайдер обязан вернуть политику
// сам, иначе ход падает с "Cannot read properties of undefined (reading
// 'modelInvocable')".
check('кандидат несёт invocation', candidate?.invocation !== undefined)
check('invocation.modelInvocable — boolean', typeof candidate?.invocation?.modelInvocable === 'boolean', String(candidate?.invocation?.modelInvocable))
check('invocation.userInvocable — boolean', typeof candidate?.invocation?.userInvocable === 'boolean', String(candidate?.invocation?.userInvocable))

const definition = await provider.get(candidate)
check('get() вернул определение', definition !== undefined)
check('тело навыка содержит заголовок', definition?.content?.includes('# Стандарты разработки 1С'))
check('тело навыка содержит карту справочников', definition?.content?.includes('references/queries.md'))
check('определение несёт resourceBase', definition?.resourceBase?.kind === 'directory')
check('определение несёт invocation', definition?.invocation !== undefined)
check('определение несёт путь к файлу', typeof definition?.path === 'string' && definition.path.endsWith('SKILL.md'), definition?.path)

// Политика не должна быть общим изменяемым объектом: правка одного результата
// не смеет влиять на следующий вызов.
if (definition?.invocation !== undefined) definition.invocation.modelInvocable = false
const afterMutation = await provider.get(candidate)
check('invocation не разделяется между вызовами', afterMutation?.invocation?.modelInvocable === true, String(afterMutation?.invocation?.modelInvocable))

// Справочники реально лежат там, куда указывает resourceBase.
const referenceBase = definition?.resourceBase?.path
const naming = await readFile(join(referenceBase, 'references', 'naming.md'), 'utf8')
check('справочник читается по resourceBase', naming.includes('std454'))
check('справочник помечает стандарты номерами', /std\d+/.test(naming))

// Пустой каталог навыков не должен валить провайдера.
const isolated = fakeContext()
plugin.apply(isolated, { skillRoot: 'no-such-root' })
const emptyCandidates = await isolated.registrations[0]?.provider.list({})
check('отсутствующий каталог даёт пустой каталог', Array.isArray(emptyCandidates) && emptyCandidates.length === 0)
check('отсутствующий каталог логируется', isolated.warnings.length > 0)

// Пользовательское имя навыка.
const renamed = fakeContext()
plugin.apply(renamed, { skillName: 'dsh-1c-v8std-standards' })
const renamedCandidates = await renamed.registrations[0]?.provider.list({})
check('config.skillName принимается', renamedCandidates.length === 1)

// Снятие регистрации.
for (const disposer of ctx.disposers) disposer()
check('снятие плагина убирает провайдера', ctx.registrations.length === 0)

console.log(`\n${failures.length === 0 ? 'Все проверки пройдены' : `Провалено проверок: ${failures.length}`}`)
if (failures.length > 0) process.exit(1)
