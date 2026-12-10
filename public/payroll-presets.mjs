// Editable examples transcribed from the six supplied motivation documents.
// Zero is a separate band; adjacent boundaries are explicit, never epsilon-rounded.
const quality=(max,amounts)=>[{min:0,max:0,bonusCents:amounts[0]*100},{min:0,minOpen:true,max,bonusCents:amounts[1]*100},{min:max,minOpen:true,max:null,bonusCents:amounts[2]*100}];
const band=(name,unit,tiers,period='month')=>({name,unit,mode:'band',tiers,period});
const rate=(name,unit,condition,max,amounts)=>({name,unit,mode:'conditional_unit',condition,tiers:quality(max,amounts)});
const late='Опоздавшие отгрузки, %',receiving='Приёмки более 2 дней, %';
const assembly=[rate('Сборка заказов, штуки','шт.',late,3,[.3,.2,.1]),rate('Сборка заказов, строки','стр.',late,3,[3,2,1])];
const receipt=[rate('Приёмка товара, штуки','шт.',receiving,10,[.3,.2,.1]),rate('Приёмка товара, строки','стр.',receiving,10,[20,15,10])];
const packing=[{name:'Комплектация заказов, штуки',unit:'шт.',mode:'unit',bonusCents:10,target:1,cap:100},{name:'Комплектация заказов, строки',unit:'стр.',mode:'unit',bonusCents:80,target:1,cap:100}];
const preset=(id,name,base,metrics)=>({id,name,config:{mode:'workdays',baseCents:base*100,normMinutes:0,metrics,templateName:name}});
const volumeBand=(name,unit,low,high)=>band(name,unit,[{min:0,max:low,maxOpen:true,bonusCents:0},{min:low,max:high,bonusCents:200000},{min:high,minOpen:true,max:null,bonusCents:400000}]);
const driverQuality=name=>band(name,'%',[{min:0,max:0,bonusCents:400000},{min:0,minOpen:true,max:1,bonusCents:0},{min:1,minOpen:true,max:null,bonusCents:-400000}]);
export const builtinPresets=[
 preset('builtin-manager','Руководитель склада',90000,[band('Корректировки заказов','%',quality(3,[7000,2000,0])),band('Претензии на сервис','%',[{min:0,max:0,bonusCents:700000},{min:.1,max:2,bonusCents:200000},{min:2,minOpen:true,max:null,bonusCents:0}]),band(receiving,'% ',quality(10,[8000,2000,0])),band(late,'%',quality(3,[8000,2000,0])),band('Потери ЛИ и ПИ за квартал','%',quality(.05,[30000,10000,0]),'quarter')]),
 preset('builtin-senior','Старший кладовщик',70000,[band('Производительность склада','шт./дн.',[{min:0,max:2000,maxOpen:true,bonusCents:100000},{min:2000,max:6000,maxOpen:true,bonusCents:500000},{min:6000,max:null,bonusCents:1000000}]),band(receiving,'%',quality(10,[5000,3000,0])),band(late,'%',quality(5,[5000,3000,0])),band('Корректировки заказов','%',quality(3,[5000,1000,0])),band('Расхождения ЛИ и ПИ','%',quality(.1,[5000,2000,0]))]),
 preset('builtin-picker','Сборщик',55000,assembly),preset('builtin-receiver','Приёмщик',55000,receipt),
 preset('builtin-driver','Водитель',100000,[volumeBand('Пробег','км',1000,1800),volumeBand('Отгруженные торговые точки','ТТ',120,180),volumeBand('Вес отгруженного товара','кг',1000,2000),driverQuality(late),driverQuality('Ошибочно оформленные ТТН и УПД'),{name:'Компенсация пройденного пути',unit:'км',mode:'unit',bonusCents:170,target:1,cap:100}])
];
export const warehouseOperations=[...receipt,...assembly,...packing];
