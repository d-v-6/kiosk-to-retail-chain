export const defaultTimeScaleStepMinutes = 30

export interface TimeScaleSelection {
  nowAbsolute:number
  stepMinutes:number
  targets:number[]
  targetAbsolute:number|null
}

/** Build at most one day's future marks without rounding safe integer minutes. */
export function buildTimeScaleSelection(nowAbsolute:number,stepMinutes=defaultTimeScaleStepMinutes):TimeScaleSelection {
  if(!Number.isSafeInteger(nowAbsolute)||nowAbsolute<0)throw new Error('Некорректная текущая игровая минута')
  if(!Number.isSafeInteger(stepMinutes)||stepMinutes<=0||stepMinutes>1440)throw new Error('Шаг перемотки должен быть целым числом от 1 до 1440 минут')

  const now=BigInt(nowAbsolute),step=BigInt(stepMinutes)
  const maximum=BigInt(Number.MAX_SAFE_INTEGER)
  const end=now+1440n<maximum?now+1440n:maximum
  const targets:number[]=[]
  for(let target=(now/step+1n)*step;target<=end;target+=step)targets.push(Number(target))

  return {nowAbsolute,stepMinutes,targets,targetAbsolute:targets[0]??null}
}
