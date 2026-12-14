import { expect, test } from '@playwright/test'
import { demoConfig, type GameConfig } from '../../src/game-core/game-config'

for (const viewport of [{ width:1440,height:900 }, { width:390,height:844 }, { width:320,height:400 }, { width:568,height:320 }]) {
  test(`sales hours remain readable in header ${viewport.width}×${viewport.height}`, async ({page}) => {
    await page.setViewportSize(viewport)
    await page.goto('/')
    const hours = page.getByTestId('sales-hours')
    await expect(hours.getByText('Продажи',{exact:true})).toBeVisible()
    await expect(hours.getByTestId('sales-hours-range')).toHaveText('09:00–18:00')
    await expect(page.getByTestId('owner')).toHaveText('1250')
    const typography = await hours.evaluate(element => {
      const label=element.firstElementChild!,range=element.lastElementChild!
      const account=element.nextElementSibling!.querySelector('[aria-label="Личный счёт"]')!
      return { labelBottom:label.getBoundingClientRect().bottom, rangeTop:range.getBoundingClientRect().top, labelSize:getComputedStyle(label).fontSize, accountLabelSize:getComputedStyle(account.firstElementChild!).fontSize, rangeSize:getComputedStyle(range).fontSize, accountValueSize:getComputedStyle(account.lastElementChild!).fontSize }
    })
    expect(typography.labelBottom).toBeLessThanOrEqual(typography.rangeTop)
    expect(typography.labelSize).toBe(typography.accountLabelSize)
    expect(typography.rangeSize).toBe(typography.accountValueSize)
    const geometry = await hours.evaluate(element => {
      const box = element.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(element)
      const text = range.getBoundingClientRect()
      const toolbar = element.closest('.q-toolbar')!.getBoundingClientRect()
      const menu = document.getElementById('menu-launcher')!.getBoundingClientRect()
      const account = element.nextElementSibling!.getBoundingClientRect()
      return { x:box.x, right:box.right, top:text.top, bottom:text.bottom, textRight:text.right, toolbarTop:toolbar.top, toolbarBottom:toolbar.bottom, toolbarRight:toolbar.right, menuRight:menu.right, menuCenter:menu.y+menu.height/2, hoursCenter:box.y+box.height/2, accountLeft:account.left, accountCenter:account.y+account.height/2 }
    })
    expect(geometry.x).toBeGreaterThanOrEqual(geometry.menuRight)
    expect(geometry.textRight).toBeLessThanOrEqual(geometry.accountLeft)
    expect(Math.abs(geometry.hoursCenter-geometry.menuCenter)).toBeLessThanOrEqual(1)
    expect(Math.abs(geometry.accountCenter-geometry.menuCenter)).toBeLessThanOrEqual(1)
    expect(geometry.textRight).toBeLessThanOrEqual(geometry.toolbarRight)
    expect(geometry.top).toBeGreaterThanOrEqual(geometry.toolbarTop)
    expect(geometry.bottom).toBeLessThanOrEqual(geometry.toolbarBottom)
    expect(await page.evaluate(() => [document.documentElement.scrollWidth > innerWidth,document.documentElement.scrollHeight > innerHeight,document.body.scrollWidth > innerWidth,document.body.scrollHeight > innerHeight])).toEqual([false,false,false,false])
    await page.getByRole('button',{name:'Меню',exact:true}).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('button',{name:'Меню',exact:true})).toBeFocused()
    await expect(hours.getByText('Продажи',{exact:true})).toBeVisible()
    await expect(hours.getByTestId('sales-hours-range')).toHaveText('09:00–18:00')
  })
}

test('header follows configured retail sales minutes independently of legacy hours and current clock', async ({page}) => {
  const config:GameConfig = {
    ...demoConfig, tradeStart:1,tradeEnd:2,
    retail:{...demoConfig.retail!,time:{...demoConfig.retail!.time,initialMinute:480,startMinute:615,endMinute:1045,dayRealSecondsPerHour:3600000,nightRealSecondsPerHour:3600000}},
  }
  await page.addInitScript(settings => { (window as Window & {__retailTestConfig?:unknown}).__retailTestConfig=settings },config)
  await page.goto('/')
  await expect(page.getByTestId('game-clock')).toContainText('08:00')
  await expect(page.getByTestId('sales-hours-range')).toHaveText('10:15–17:25')
  await page.reload()
  await expect(page.getByTestId('sales-hours-range')).toHaveText('10:15–17:25')
})

test('header follows fractional legacy sales hours when retail simulation is absent', async ({page}) => {
  const config:GameConfig={ownerStart:1000,openingCost:100,upgradeCost:200,purchasePrice:5,salePrice:20,cutoffHour:18,minimumDeliveryDays:1,arrivalHour:9,tradeStart:10.5,tradeEnd:17.75,expenses:{kiosk:[],store:[]}}
  await page.addInitScript(settings => { (window as Window & {__retailTestConfig?:unknown}).__retailTestConfig=settings },config)
  await page.goto('/')
  await expect(page.getByTestId('sales-hours-range')).toHaveText('10:30–17:45')
})

test('header wraps only when intrinsic content no longer fits, including text enlargement', async ({page}) => {
  await page.setViewportSize({width:320,height:400})
  const config:GameConfig={...demoConfig,ownerStart:1_000_000_000_000}
  await page.addInitScript(settings => { (window as Window & {__retailTestConfig?:unknown}).__retailTestConfig=settings },config)
  await page.goto('/')
  await expect(page.getByTestId('owner')).toHaveText('1000000000000')
  async function expectContentFit() {
    const boxes=await page.getByTestId('sales-hours').evaluate(element=>{
      const toolbar=element.closest('.q-toolbar')!,style=getComputedStyle(toolbar)
      const elements=[document.getElementById('menu-launcher')!,element,element.nextElementSibling!]
      const rects=elements.map(child=>child.getBoundingClientRect())
      const textRects=elements.map(child=>{const range=document.createRange();range.selectNodeContents(child.querySelector('.q-card')??child);return range.getBoundingClientRect()})
      const available=toolbar.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)
      const needed=rects.reduce((sum,rect)=>sum+rect.width,0)+2*parseFloat(style.columnGap)
      return {available,needed,rects:rects.map(rect=>({x:rect.x,right:rect.right,top:rect.top,bottom:rect.bottom,center:rect.y+rect.height/2})),textRects:textRects.map(rect=>({left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom})),width:innerWidth,overflow:[document.documentElement.scrollWidth>innerWidth,document.documentElement.scrollHeight>innerHeight,document.body.scrollWidth>innerWidth,document.body.scrollHeight>innerHeight]}
    })
    const [menu,hours,account]=boxes.rects
    if(boxes.needed<=boxes.available){
      expect(Math.abs(menu!.center-hours!.center)).toBeLessThanOrEqual(1)
      expect(Math.abs(menu!.center-account!.center)).toBeLessThanOrEqual(1)
      expect(menu!.right).toBeLessThanOrEqual(hours!.x)
      expect(hours!.right).toBeLessThanOrEqual(account!.x)
    }else{
      expect(account!.top).toBeGreaterThanOrEqual(Math.max(menu!.bottom,hours!.bottom))
    }
    for(const [index,rect] of boxes.rects.entries()){
      expect(rect.x).toBeGreaterThanOrEqual(0)
      expect(rect.right).toBeLessThanOrEqual(boxes.width)
      if(index>0){
        expect(boxes.textRects[index]!.left).toBeGreaterThanOrEqual(rect.x-.5)
        expect(boxes.textRects[index]!.right).toBeLessThanOrEqual(rect.right+.5)
      }
    }
    expect(boxes.overflow).toEqual([false,false,false,false])
    return boxes.needed>boxes.available
  }
  await expectContentFit()
  await page.addStyleTag({content:'.hud-account-value{font-size:20px!important}'})
  expect(await expectContentFit()).toBe(true)
  await page.setViewportSize({width:600,height:400})
  expect(await expectContentFit()).toBe(false)
  await page.setViewportSize({width:320,height:400})
  expect(await expectContentFit()).toBe(true)
  await page.reload()
  await expect(page.getByTestId('sales-hours-range')).toHaveText('09:00–18:00')
  await expectContentFit()
})
