import { describe, expect, it } from 'vitest'

interface TimeScaleSelection {
  nowAbsolute:number
  stepMinutes:number
  targets:number[]
  targetAbsolute:number|null
}

// Test-first public boundary agreed with the coordinator. Keep the dynamic path
// until T010 supplies the module, so typecheck remains useful during the red phase.
const modulePath = '../../src/game-core/time-scale-selection'
async function loadBuilder():Promise<(now:number, step?:number)=>TimeScaleSelection> {
  const module = await import(modulePath) as { buildTimeScaleSelection:(now:number, step?:number)=>TimeScaleSelection }
  expect(module.buildTimeScaleSelection, 'публичное построение будущих отметок').toBeTypeOf('function')
  return module.buildTimeScaleSelection
}
async function selection(nowAbsolute:number, stepMinutes?:number):Promise<TimeScaleSelection> {
  return (await loadBuilder())(nowAbsolute,stepMinutes)
}

// Independent bounded oracle: inspect the next 1440 integer minutes rather than
// repeating the implementation's likely rounding/multiplication algorithm.
function expectedTargets(now:number, step:number):number[] {
  const result:number[] = []
  for (let offset=1n; offset<=1440n; offset++) {
    const target = BigInt(now) + offset
    if (target > BigInt(Number.MAX_SAFE_INTEGER)) break
    if (target % BigInt(step) === 0n) result.push(Number(target))
  }
  return result
}

describe('будущие отметки игровой перемотки', () => {
  it('по умолчанию использует полчаса: 09:37 → 10:00…09:30 следующего дня', async () => {
    const result = await selection(9*60+37)
    expect(result).toMatchObject({ nowAbsolute:577, stepMinutes:30, targetAbsolute:600 })
    expect(result.targets).toHaveLength(48)
    expect(result.targets.slice(0,3)).toEqual([600,630,660])
    expect(result.targets.at(-1)).toBe(1440+9*60+30)
    expect(result.targets).toEqual(expectedTargets(577,30))
  })

  it('на точной отметке начинает со следующей, а последний вариант равен ровно суткам', async () => {
    const result = await selection(570,30)
    expect(result.targetAbsolute).toBe(600)
    expect(result.targets[0]).toBe(600)
    expect(result.targets.at(-1)).toBe(2010)
    expect(result.targets).not.toContain(570)
    expect(result.targets).toHaveLength(48)
  })

  it('переходит через полночь без календаря и не переносит исходные минуты на все цели', async () => {
    const result = await selection(7*1440+23*60+37,30)
    expect(result.targetAbsolute).toBe(8*1440)
    expect(result.targets.slice(0,3)).toEqual([8*1440,8*1440+30,8*1440+60])
    expect(result.targets.at(-1)).toBe(8*1440+23*60+30)
    expect(result.targets.every(target=>target%30===0)).toBe(true)
  })

  it('в начале новой игры не предлагает равную нулевую минуту', async () => {
    const result = await selection(0,30)
    expect(result.targetAbsolute).toBe(30)
    expect(result.targets.at(-1)).toBe(1440)
    expect(result.targets).not.toContain(0)
  })

  it.each([1,15,30,60,90,1440])('при шаге %i возвращает все и только допустимые цели', async step => {
    const now = 4*1440+9*60+37
    const result = await selection(now,step)
    expect(result.nowAbsolute).toBe(now)
    expect(result.stepMinutes).toBe(step)
    expect(result.targets).toEqual(expectedTargets(now,step))
    expect(result.targetAbsolute).toBe(result.targets[0])
    expect(result.targets.every((target,index)=>Number.isSafeInteger(target)&&target>now&&target<=now+1440&&(index===0||target>result.targets[index-1]!))).toBe(true)
  })

  it('поддерживает допустимый шаг, не делящий сутки: выравнивание по абсолютной шкале', async () => {
    const now = 2*1440+23*60+57
    const result = await selection(now,17)
    expect(result.targets.slice(0,2)).toEqual([4318,4335])
    expect(result.targets).toEqual(expectedTargets(now,17))
    expect(result.targets.at(-1)!-now).toBeLessThanOrEqual(1440)
  })

  it('устаревшая выбранная отметка не входит в новый набор после хода игровых часов', async () => {
    const initial = await selection(577,30)
    expect(initial.targetAbsolute).toBe(600)
    const atTarget = await selection(600,30)
    expect(atTarget.targetAbsolute).toBe(630)
    expect(atTarget.targets).not.toContain(initial.targetAbsolute)
    const afterTarget = await selection(601,30)
    expect(afterTarget.targetAbsolute).toBe(630)
    expect(afterTarget.targets).not.toContain(initial.targetAbsolute)
    expect(initial.targetAbsolute).toBe(600)
    expect(initial.targets[0]).toBe(600)
  })

  it('не теряет допустимую последнюю безопасную минуту при шаге один', async () => {
    const maximum = Number.MAX_SAFE_INTEGER
    const result = await selection(maximum-2,1)
    expect(result.targets).toEqual([maximum-1,maximum])
    expect(result.targetAbsolute).toBe(maximum-1)
    expect(result.targets.every(Number.isSafeInteger)).toBe(true)
  })

  it('не переполняет верхнюю границу при шаге полчаса', async () => {
    const maximum = Number.MAX_SAFE_INTEGER
    const result = await selection(maximum-10,30)
    expect(result.targets).toEqual([maximum-1])
    expect(result.targetAbsolute).toBe(maximum-1)
    expect(result.targets).toEqual(expectedTargets(maximum-10,30))
  })

  it.each([Number.MAX_SAFE_INTEGER-1,Number.MAX_SAFE_INTEGER])('явно возвращает отсутствие целей у безопасной границы %i', async now => {
    const result = await selection(now,30)
    expect(result).toMatchObject({ nowAbsolute:now, stepMinutes:30, targets:[], targetAbsolute:null })
  })

  it.each([0,-1,0.5,30.5,1441,Number.MAX_SAFE_INTEGER,NaN,Infinity,-Infinity])('отклоняет недопустимый шаг %s', async step => {
    const build = await loadBuilder()
    expect(()=>build(577,step)).toThrow()
  })

  it.each([-1,0.5,577.5,Number.MAX_SAFE_INTEGER+1,NaN,Infinity,-Infinity])('отклоняет недопустимую текущую минуту %s', async now => {
    const build = await loadBuilder()
    expect(()=>build(now,30)).toThrow()
  })
})
