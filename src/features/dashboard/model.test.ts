import { missingBalanceReason, morningChangeReading } from "./day-readings";
import { overviewPresentation } from "./presentation";
import { preferredRecordedDate } from "../../components/record-dates";
import { chartScale } from "../../components/chart-scale";
import assert from "node:assert/strict";
import { test } from "node:test";
import { energyEquationReadings, overview, overviewDays, latestMorningWeight } from "./model";
import { prepareMealActions } from "../meals/records";
import { emptyNutrition, type MealView } from "../meals/model";
import { emptyEnergy, type EnergySnapshot } from "../activities/model";
import { linkedDate } from "../measurements/calendar";
import type { MeasurementDisplay } from "../measurements/entry-state";
import { summaryCards } from "./summary-cards";
import { linkedTrend } from "../../components/metric-trend-model";
const observed = (date: string, patch: Partial<MeasurementDisplay> = {}): MeasurementDisplay => ({ id: date, recordDate: date, period: "daytime", weightKg: "70.00", bodyFatPercent: "20.00", fasting: true, sourceLocalTime: date + " 08:00:00", recordKind: "observed", timezone: "Asia/Shanghai", sourceType: "manual", sourceSystem: null, sourceRecordId: null, entryChannel: "manual", deviceLabel: "虚构秤", timePrecision: "minute", updatedAt: date, ...patch });
const makeMeal = (date: string, caloriesKcal: string): MealView => prepareMealActions({ operationId: "fictional-overview", actions: [{ kind: "save_meal", date, mealType: "午餐", items: [{ kind: "food", name: "虚构食物", sourceKind: "reference", nutrition: { ...emptyNutrition(), caloriesKcal } }] }] }, { foods: [], meals: [] }, "manual")[0].meal!;
const meal = (date:string,caloriesKcal:string):MealView => ({...makeMeal(date,caloriesKcal),day:{date,status:"complete",version:1,contentDigest:"fictional",source:"user"}});
const expenditure = (date: string, totalKcal: string) => ({ id: date, version: 1, deletedAt: null, date, restingKcal: null, activeKcal: null, totalKcal, timezone: "Asia/Shanghai", sourceSystem: null, sourceRecordId: null, sourceOccurredAt: null, sourceUnit: "kcal" as const, syncStatus: "confirmed" as const });

test("状态卡锚定今日摄入、最近晨重和今日消耗，小图保留零与未知",()=>{
  const presentation=overviewPresentation([meal("2024-08-02","0")],[observed("2024-08-01")],{...emptyEnergy(),days:[expenditure("2024-07-31","2400")]},"2024-08-03");
  const cards=summaryCards(presentation,"2024-08-03");
  assert.deepEqual(cards.map(card=>card.date),["2024-08-03","2024-08-01","2024-08-03"]);
  assert.equal(cards[0].title,"今日摄入");assert.equal(cards[0].value,"—");
  assert.equal(cards[0].trend.points.at(-2)?.value,0);assert.equal(cards[0].trend.points.at(-1)?.value,null);
  assert.equal(cards[2].fact,"缺全天消耗");
  for(const card of cards){
    const url=new URL(card.href,"https://example.test"),query=Object.fromEntries(url.searchParams);
    const linked=linkedTrend(query);assert.equal(linked?.date,card.date);
    assert.equal(linked?.from,card.trend.points[0].date);assert.equal(linked?.to,card.trend.points.at(-1)?.date);
  }
});

test("空账号小图不补零，趋势链接拒绝非法日期、超长和不相交范围",()=>{
  const cards=summaryCards(overviewPresentation([],[],emptyEnergy(),"2024-08-03"),"2024-08-03");
  assert.ok(cards.every(card=>card.value==="—"&&card.trend.points.every(point=>point.value===null)));
  const valid={view:"trend",date:"2024-08-03",from:"2024-07-28",to:"2024-08-03"};
  assert.ok(linkedTrend(valid));
  for(const patch of [{from:"2024-99-99"},{from:"2024-02-31"},{date:"2024-08-04"},{from:"2000-01-01"},{view:"record"},{date:["2024-08-03","2024-08-04"]}])assert.equal(linkedTrend({...valid,...patch}),null);
});

test("总览卡片各取最近记录日，跨零点保留昨日餐次且不影响当天汇总", () => {
  const meals = [meal("2024-08-02", "200"), meal("2024-08-02", "300"), meal("2024-08-01", "400")];
  const snapshot = { ...emptyEnergy(), days: [expenditure("2024-08-01", "2400")] };
  const result = overviewPresentation(meals, [], snapshot, "2024-08-03");
  assert.equal(result.latestIntake?.date, "2024-08-02"); assert.equal(result.latestIntake?.meals.length, 2);
  assert.equal(result.latestIntake?.totals.values.caloriesKcal, "500.0000");
  assert.equal(result.latestEnergy?.date, "2024-08-01"); assert.equal(result.summary.mealCount, 0);
  assert.equal(overviewPresentation([...meals, meal("2024-07-01", "800")], [], snapshot, "2024-08-03").latestIntake?.date, "2024-08-02");
});
test("最新日的未知、零和部分保留，删除与未来记录不挤掉有效历史", () => {
  const known = meal("2024-08-01", "100"), unknown = { ...meal("2024-08-02", "0"), items: [] };
  const partial = { ...expenditure("2024-08-02", "0"), totalKcal: null, restingKcal: "2000" };
  const snapshot = { ...emptyEnergy(), days: [expenditure("2024-08-01", "2400"), partial, expenditure("2024-08-04", "9000")] };
  const result = overviewPresentation([known, unknown, meal("2024-08-04", "9000")], [], snapshot, "2024-08-03");
  assert.equal(result.latestIntake?.date, "2024-08-02"); assert.equal(result.latestIntake?.totals.values.caloriesKcal, null);
  assert.equal(result.latestEnergy?.date, "2024-08-02"); assert.equal(result.latestEnergy?.totalKcal, null);
  const zero = overviewPresentation([meal("2024-08-03", "0")], [], { ...emptyEnergy(), days: [expenditure("2024-08-03", "0")] }, "2024-08-03");
  assert.equal(Number(zero.latestIntake?.totals.values.caloriesKcal), 0); assert.equal(zero.latestEnergy?.totalKcal, "0");
  const deleted = overviewPresentation([known, { ...unknown, deletedAt: "2024-08-03" }], [], { ...snapshot, days: snapshot.days.map(row => row.date === partial.date ? { ...row, deletedAt: "2024-08-03" } : row) }, "2024-08-03");
  assert.equal(deleted.latestIntake?.date, known.date); assert.equal(deleted.latestEnergy?.date, known.date);
});
test("只有已完成活动也算最近消耗日，空账号和公式资料不生成摘要", () => {
  const base = { ...expenditure("2024-08-02", "0"), name: "虚构步行", completed: true, durationMinutes: null, caloriesKcal: null };
  const result = overviewPresentation([], [], { ...emptyEnergy(), activities: [base, { ...base, id: "pending", date: "2024-08-03", completed: false }] }, "2024-08-03");
  assert.equal(result.latestEnergy?.date, "2024-08-02"); assert.equal(result.latestEnergy?.totalKcal, null);
  const empty = overviewPresentation([], [], emptyEnergy(), "2024-08-03");
  assert.equal(empty.latestIntake, null); assert.equal(empty.latestEnergy, null);
});
test("总览仅统计当天有效摄入，未知消耗不制造盈余", () => {
  const record = meal("2024-08-01", "200"), today = overview([record], [], "2024-08-01"), empty = overview([record], [], "2024-08-02");
  assert.equal(today.mealCount, 1); assert.equal(today.nutrition.values.caloriesKcal, "200.0000"); assert.equal(today.nutrition.incomplete.proteinG, true); assert.equal(empty.mealCount, 0); assert.equal(empty.nutrition.values.caloriesKcal, null); assert.equal(today.energyBalance, null);
  assert.equal(overview([{ ...record, deletedAt: "2024-08-02" }], [], "2024-08-01").mealCount, 0);
});
test("跨闰日严格配对D+1与D晨重，末日使用范围外的次日记录", () => {
  const rows = [observed("2024-02-28"), observed("2024-02-29", { weightKg: "70.25" }), observed("2024-03-01", { weightKg: "70.05" })];
  const days = overviewDays([], rows, ["2024-02-28", "2024-02-29"]);
  assert.deepEqual(days.map(day => day.weightChangeKg), [.25, -.2]); assert.equal(days[1].nextDate, "2024-03-01");
  assert.equal(days[1].nextMorning?.recordDate, "2024-03-01");
});
test("缺日不跨越配对，晚间不混入，未来晨重不提前展示", () => {
  const rows = [observed("2024-03-01"), observed("2024-03-03", { weightKg: "69.5" }), observed("2024-03-01", { id: "evening", period: "evening", fasting: false, weightKg: "80" })];
  assert.equal(overviewDays([], rows, ["2024-03-01"])[0].weightChangeKg, null);
  assert.equal(overviewDays([], [observed("2024-03-01"), observed("2024-03-02")], ["2024-03-01"], emptyEnergy(), "2024-03-01")[0].weightChangeKg, null);
});
test("单日明细区分缺哪天、两天没有实测、实测相同和待核对", () => {
  const day = overviewDays([], [observed("2024-03-01")], ["2024-03-01"])[0];
  assert.equal(morningChangeReading(day), "缺 03.02 晨重");
  assert.equal(morningChangeReading({ ...day, morning: null }), "无晨重记录");
  assert.equal(morningChangeReading({ ...day, morning: null, nextMorning: observed("2024-03-02") }), "缺 03.01 晨重");
  assert.equal(morningChangeReading({ ...day, nextMorning: observed("2024-03-02"), weightChangeKg: 0 }), "无变化");
  assert.equal(morningChangeReading({ ...day, nextMorning: observed("2024-03-02"), ambiguous: true }), "晨重待核对");
});

test("摄入减最终消耗得到带符号盈余，未知与实际零不同", () => {
  const energy: EnergySnapshot = { ...emptyEnergy(), days: [expenditure("2024-03-01", "500"), expenditure("2024-03-02", "600"), expenditure("2024-03-03", "0")] };
  const days = overviewDays([meal("2024-03-01", "600"), meal("2024-03-02", "400"), meal("2024-03-03", "0")], [], ["2024-03-01", "2024-03-02", "2024-03-03", "2024-03-04"], energy);
  assert.deepEqual(days.map(day => day.energyBalance), [100, -200, 0, null]);
  assert.equal(days[3].energy.totalKcal, null); assert.equal(days[3].nutrition, null);
  assert.equal(overview([meal("2024-03-01", "600")], [], "2024-03-01", energy).energyBalance, 100);
});
test("独立坐标轴使用整齐等距刻度，包含零且覆盖正负值", () => {
  for (const [values, unit] of [[[2480, 3150], "kcal"], [[-530, 760], "kcal"], [[-0.3, 0.4], "kg"], [[-12000, 400], "kcal"], [[0], "kcal"], [[], "kg"]] as const) {
    const scale = chartScale([...values], unit);
    assert.ok(scale.min <= Math.min(0, ...values)); assert.ok(scale.max >= Math.max(0, ...values));
    assert.ok(scale.ticks.includes(0));
    scale.ticks.slice(1).forEach((tick, i) => assert.ok(Math.abs(tick - scale.ticks[i] - scale.step) < 1e-8));
  }
  assert.deepEqual(chartScale([-530,760]).ticks, [-1000,0,1000]);
  assert.deepEqual(chartScale([-.3,.4], "kg").ticks, [-.5,0,.5]);
  assert.deepEqual(chartScale([-.05], "kg").ticks, [-.1,0]);
});
test("当天记全但部分热量未知时收支留空，补齐后可使用估算值", () => {
  const date = "2024-03-01";
  const energy = {
    ...emptyEnergy(),
    days: [{ ...expenditure(date, "200"), totalKcal: null, restingKcal: "200", activeKcal: "0", restingEstimated: true }],
  };
  const confirmedMeal = (extraCalories: string | null): MealView => {
    const [{ meal }] = prepareMealActions({
      operationId: "fictional-partial",
      actions: [{
        kind: "save_meal", date, mealType: "午餐",
        items: [
          { kind: "food", name: "估算食物", sourceKind: "estimated", nutrition: { ...emptyNutrition(), caloriesKcal: "300" } },
          { kind: "food", name: "配菜", sourceKind: extraCalories === null ? "unknown" : "reference", nutrition: { ...emptyNutrition(), caloriesKcal: extraCalories } },
        ],
      }],
    }, { foods: [], meals: [] }, "manual");
    return { ...meal!, day: { date, status: "complete", version: 1, contentDigest: "fictional", source: "user" } };
  };

  const partial = confirmedMeal(null);
  const day = overviewDays([partial], [], [date], energy)[0];
  assert.equal(day.nutrition?.values.caloriesKcal, "300.0000");
  assert.equal(day.nutrition?.incomplete.caloriesKcal, true);
  assert.equal(day.energyBalance, null);
  assert.equal(day.balanceEligible, false);
  assert.equal(overview([partial], [], date, energy).energyBalance, null);
  assert.equal(day.displayEnergy?.balance, "—");
  assert.equal(day.week?.coveredDays, 0);
  assert.equal(day.week?.energyBalance, null);
  assert.equal(missingBalanceReason(day), "部分热量未知");

  const complete = confirmedMeal("0");
  const restored = overviewDays([complete], [], [date], energy)[0];
  assert.equal(restored.nutrition?.incomplete.proteinG, true);
  assert.equal(restored.energy.estimated, true);
  assert.equal(restored.balanceEligible, true);
  assert.equal(restored.energyBalance, 100);
  assert.equal(overview([complete], [], date, energy).energyBalance, 100);
  assert.equal(restored.week?.coveredDays, 1);
  assert.equal(restored.week?.energyBalance, 100);
});
test("身体卡仅取真实空腹晨重，晚间与估计不进入", () => {
  const early = observed("2024-03-01", { updatedAt: "2024-04-01" }), morning = observed("2024-03-02"), evening = observed("2024-03-03", { id: "evening", period: "evening", fasting: false }), estimate = observed("2024-03-04", { recordKind: "estimated" });
  assert.equal(latestMorningWeight([early, morning, evening, estimate], "2024-03-04")?.id, morning.id); assert.equal(latestMorningWeight([evening, estimate], "2024-03-04"), null);
});
test("详情链接验证真实日历日期", () => {
  assert.equal(linkedDate("2024-02-29"), "2024-02-29"); for (const date of ["2023-02-29", "2024-13-01", "today", ["2024-03-01"], undefined]) assert.equal(linkedDate(date), null);
});

test("无完整收支时保留仅体脂、晚间及估计的实际记录日期，不把配对前日当成事实", () => {
  const records = [observed("2024-03-01", { period:"evening", fasting:false }), observed("2024-03-03", { weightKg:null }), observed("2024-03-04", { recordKind:"estimated" }), observed("2024-04-01")];
  const view = overviewPresentation([], records, emptyEnergy(), "2024-03-05");
  assert.deepEqual(view.recordDates, ["2024-03-01","2024-03-03","2024-03-04"]);
  assert.equal(view.days.find(day => day.date==="2024-03-04")?.morning, null);
  assert.equal(preferredRecordedDate(view.days,view.today, day=>day.energyBalance!==null, day=>view.recordDates.includes(day.date)),"2024-03-04");
  assert.equal(view.recordDates.includes("2024-03-02"),false);
});

test("未确认与未记全保留摄入，但不生成盈余；确认后恢复且0可计算",()=>{
 const date="2024-03-01", energy={...emptyEnergy(),days:[expenditure(date,"200")]};
 for(const status of ["unconfirmed","incomplete"] as const){
  const record={...meal(date,"300"),day:{...meal(date,"300").day!,status}};
  const day=overviewDays([record],[],[date],energy)[0];
  assert.equal(day.nutrition?.values.caloriesKcal,"300.0000");assert.equal(day.energyBalance,null);assert.equal(day.balanceEligible,false);assert.equal(day.mealDayStatus,status);
  assert.equal(overview([record],[],date,energy).energyBalance,null);
 }
 assert.equal(overviewDays([meal(date,"0")],[],[date],energy)[0].energyBalance,-200);
});

test("服务端展示算式使用必要的小数，既有记录精度与真实差值不变",()=>{
 for(const [a,b] of [["2000.4","1900.6"],["2000","1901"],["0","0"],["3100.2222","2900.7777"],["0.4","0.6"]]){
  const difference=(Math.round(Number(a)*10000)-Math.round(Number(b)*10000))/10000;
  const shown=energyEquationReadings(a,b,difference),n=(value:string)=>Number(value.replaceAll(",",""));
  assert.ok(Math.abs(n(shown.intake)-n(shown.expenditure)-n(shown.balance))<1e-7);
 }
 assert.equal(energyEquationReadings("2000","1901",99).balance,"+99");
 assert.equal(energyEquationReadings("2000.4","1900.6",99.8).intake,"2,000.4");
 assert.equal(energyEquationReadings("0",null,null).balance,"—");
});

test("七天收支使用选中日前6日至当天，晨重严格覆盖这七天的次晨结果",()=>{
 const dates=["2024-02-24","2024-02-25","2024-02-26","2024-02-27","2024-02-28","2024-02-29","2024-03-01"];
 const meals=dates.map(date=>meal(date,"2100"));
 const energy={...emptyEnergy(),days:dates.map(date=>expenditure(date,"2400"))};
 const records=[observed(dates[0],{weightKg:"70.50"}),observed("2024-03-02",{weightKg:"69.70"})];
 const day=overviewDays(meals,records,["2024-03-01"],energy,"2024-03-02")[0];
 assert.deepEqual({from:day.week?.from,to:day.week?.through,next:day.week?.nextDate,count:day.week?.coveredDays,balance:day.week?.energyBalance,change:day.week?.weightChangeKg},{from:"2024-02-24",to:"2024-03-01",next:"2024-03-02",count:7,balance:-2100,change:-.8});
 assert.equal(day.weightChangeKg,null);
});
test("七天不把缺失、未确认当成零，明确零参与覆盖天数；原小数先相加后显示",()=>{
 const dates=["2024-03-01","2024-03-02","2024-03-03","2024-03-04"];
 const meals=[meal(dates[0],"0"),meal(dates[1],"100.4"),meal(dates[2],"100.4"),{...meal(dates[3],"300"),day:{...meal(dates[3],"300").day!,status:"incomplete" as const}}];
 const energy={...emptyEnergy(),days:dates.map(date=>expenditure(date,"0"))};
 const day=overviewDays(meals,[],["2024-03-06"],energy)[0];
 assert.equal(day.week?.coveredDays,3);assert.equal(day.week?.energyBalance,200.8);assert.equal(day.energyBalance,null);
 assert.deepEqual(day.week?.missingMorningDates,["2024-02-29","2024-03-07"]);
 const empty=overviewDays([],[],["2024-03-06"])[0].week!;
 assert.equal(empty.energyBalance,null);assert.equal(empty.coveredDays,0);assert.equal(empty.weightChangeKg,null);
});
test("没有当日记录的选中日仍有独立七天统计，绘图区边界不裁掉支持日期",()=>{
 const presentation=overviewPresentation([meal("2024-03-02","300")],[],{...emptyEnergy(),days:[expenditure("2024-03-02","200")]},"2024-03-05");
 assert.equal(presentation.days.find(day=>day.date==="2024-03-04")?.week?.energyBalance,100);
 assert.equal(presentation.days.find(day=>day.date==="2024-03-04")?.week?.coveredDays,1);
 assert.equal(presentation.recordDates.includes("2024-03-04"),false);
});
