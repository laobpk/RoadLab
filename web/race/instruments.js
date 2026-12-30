// Each engineering group is one four-trace view. The same column order is
// used by the live lap, engineering PB (schema 2 or 3) and CSV.
const deg = 180 / Math.PI;
const colors = ['#ff8b62', '#60e5ce', '#ceadff', '#ffda76'];
const wheels = ['左前','右前','左后','右后'];
const corners = ['fl','fr','rl','rr'];
const channel = (key,name,unit,range,d,read) => ({key,name,unit,range,d,read});
const perWheel = (key,unit,range,d,source,factor=1) => wheels.map((name,i) =>
  channel(corners[i]+'_'+key,name,unit,range,d,c=>source(c)[i]*factor));

export const groups = {
  '过弯响应': [
    channel('front_peak_pct','前轮利用','%',[0,100],1,c=>100*Math.max(c.wheelSlip[0],c.wheelSlip[1])),
    channel('rear_peak_pct','后轮利用','%',[0,100],1,c=>100*Math.max(c.wheelSlip[2],c.wheelSlip[3])),
    channel('lateral_g','横向加速度','g',[-1.6,1.6],2,c=>c.lateral/9.81),
    channel('roll_deg','车身侧倾','°',[-8,8],2,c=>c.roll*deg)
  ],
  'ESP 干预': [
    channel('yaw_target_deg_s','目标横摆速率','°/s',[-90,90],1,c=>c.yawTarget*deg),
    channel('yaw_actual_deg_s','实际横摆速率','°/s',[-90,90],1,c=>c.yawRate*deg),
    channel('esp_cut_pct','减扭请求','%',[0,100],1,c=>100*c.escCut),
    channel('esp_brake_pct','单轮制动','%',[0,100],1,c=>100*Math.max(...c.escBrake))
  ],
  '轮胎侧偏角': perWheel('slip_deg','°',[-20,20],2,c=>c.slipAngle,deg),
  '车轮转角': perWheel('steer_deg','°',[-45,45],2,c=>c.wheelSteer,deg),
  '垂向轮荷': perWheel('load_n','N',[0,10000],0,c=>c.wheelLoad),
  '悬架行程': perWheel('travel_mm','mm',[-100,100],1,c=>c.wheelTravel,1000),
  '进气与动力': [
    channel('boost_bar','实际增压','bar',[0,1.6],2,c=>c.raceEngine.boostBar),
    channel('charge_c','中冷后','°C',[-10,110],1,c=>c.raceEngine.chargeC),
    channel('density_kg_m3','空气密度','kg/m³',[.7,1.5],3,c=>c.raceEngine.density),
    channel('power_pct','动力倍率','%',[0,150],1,c=>100*c.raceEngine.powerFactor)
  ]
};
// Keep the original engineering columns in place for existing PBs.
export const instruments = Object.values(groups).flat();
// New wheel traces auto-scale in the chart. Their ranges below are broad
// sanity limits for PB readings, not clipping thresholds in the solver.
export const dynamicGroups = {
  ...groups,
  '胎面温度': perWheel('tread_c','°C',[-273,1000],1,c=>c.tyres.treadC),
  '胎体温度': perWheel('core_c','°C',[-273,1000],1,c=>c.tyres.coreC),
  '热态胎压': perWheel('pressure_kpa','kPa',[0,2000],1,c=>c.tyres.pressureKpa),
  '轮胎磨损': perWheel('wear_pct','%',[0,100],2,c=>c.tyres.wear,100),
  '有效侧偏角': perWheel('effective_slip_deg','°',[-90,90],2,c=>c.tyres.effectiveSlip,deg),
  '抓地倍率': perWheel('grip_pct','%',[0,200],1,c=>c.tyres.gripScale,100)
};
export const dynamicInstruments = Object.values(dynamicGroups).flat();
dynamicInstruments.forEach((metric,i) => {
  metric.get = row => row.lab[i];
  metric.color = colors[i%4];
  metric.signed = metric.range[0]<0 && metric.unit!=='°C';
  metric.scale = 10**metric.d;
});
export const captureLab = d => (d.tyres ? dynamicInstruments : instruments).map(metric => metric.read(d));
