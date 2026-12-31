// Each engineering group is one four-trace view. The same column order is
// used by the live lap, engineering PB (schemas 2–9) and CSV.
const deg = 180 / Math.PI;
const colors = ['#ff8b62', '#60e5ce', '#ceadff', '#ffda76'];
const wheels = ['左前','右前','左后','右后'];
const corners = ['fl','fr','rl','rr'];
const channel = (key,name,unit,range,d,read) => ({key,name,unit,range,d,read});
const perWheel = (key,unit,range,d,source,factor=1) => wheels.map((name,i) =>
  channel(corners[i]+'_'+key,name,unit,range,d,c=>source(c)[i]*factor));

const base = {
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
// New wheel traces auto-scale in the chart. Their ranges below are broad
// sanity limits for PB readings, not clipping thresholds in the solver.
const tyres = {
  '胎面温度': perWheel('tread_c','°C',[-273,1000],1,c=>c.tyres.treadC),
  '胎体温度': perWheel('core_c','°C',[-273,1000],1,c=>c.tyres.coreC),
  '热态胎压': perWheel('pressure_kpa','kPa',[0,2000],1,c=>c.tyres.pressureKpa),
  '轮胎磨损': perWheel('wear_pct','%',[0,100],2,c=>c.tyres.wear,100),
  '有效侧偏角': perWheel('effective_slip_deg','°',[-90,90],2,c=>c.tyres.effectiveSlip,deg),
  '抓地倍率': perWheel('grip_pct','%',[0,200],1,c=>c.tyres.gripScale,100)
};
const suspension = {
  '动态外倾角': perWheel('camber_deg','°',[-180,180],2,c=>c.suspension.camber,deg),
  '动态束角': perWheel('toe_deg','°',[-10,10],3,c=>c.suspension.toe,deg),
  '减振器速度': perWheel('damper_m_s','m/s',[-100,100],3,c=>c.suspension.speed),
  '减振器力': perWheel('damper_n','N',[-1e6,1e6],0,c=>c.suspension.damperForce),
  '防倾杆力': perWheel('bar_n','N',[-1e6,1e6],0,c=>c.suspension.barForce)
};
const braking = {
  '轮周速度': perWheel('wheel_km_h','km/h',[-2000,2000],1,c=>c.wheels.speed,3.6),
  '纵向滑移率': perWheel('long_slip_pct','%',[-100,100],1,c=>c.wheels.slip,100),
  'ABS 减压': perWheel('abs_release_pct','%',[0,100],1,c=>c.wheels.release,100),
  '制动转矩': perWheel('brake_torque_nm','N·m',[0,1e6],0,c=>c.wheels.brakeTorque)
};

// Optional groups are appended in bit order. Build the index closures
// once per layout, never per sample. ABS on/off share the same columns.
function layout(definitions) {
  const groups = {}, columns = [];
  for (const [group, metrics] of Object.entries(definitions)) {
    groups[group] = metrics.map((m,i) => {
      const index = columns.length;
      const metric = {...m, get: row => row.lab[index], color: colors[i],
        signed: m.range[0] < 0 && m.unit !== '°C', scale: 10**m.d};
      columns.push(metric);
      return metric;
    });
  }
  return {groups, columns};
}
const layouts = {1: layout({})};
const engineeringSchema = (tyre, motion, wheel) => 2 + (tyre ? 1 : 0) + (motion ? 2 : 0) + (wheel ? 4 : 0);
for (let mask=0; mask<8; mask++) {
  layouts[2+mask] = layout({...base, ...(mask&1 && tyres), ...(mask&2 && suspension), ...(mask&4 && braking)});
}
export const {groups, columns: instruments} = layouts[2];
export const {groups: dynamicGroups, columns: dynamicInstruments} = layouts[3];
export const schemaOf = setup => setup.tuning ? engineeringSchema(setup.dynamicTyres, setup.suspension, setup.wheels===true) : 1;
export const groupsOf = setup => layouts[schemaOf(setup)].groups;
export const columnsOf = schema => layouts[schema].columns;
export const columnsForLab = lab => Object.values(layouts).find(l => l.columns.length === lab.length).columns;
export const captureLab = d => columnsOf(engineeringSchema(d.tyres,d.suspension,d.wheels)).map(metric => metric.read(d));
