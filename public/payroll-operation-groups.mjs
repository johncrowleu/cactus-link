// Group existing motivation fields for data entry without changing their identities or rates.
export const operationGroups=['Приёмка','Сборка','Упаковка','Комплектация','Отгрузка','Доставка','Другие показатели'];
export function operationGroup(field){
 const name=String(field.name||'').toLocaleLowerCase('ru').replace(/ё/g,'е');
 if(field.quality||String(field.unit).trim()==='%')return 'Мотивационные показатели';
 if(/прием|приход/.test(name))return 'Приёмка';
 if(/сбор|собран/.test(name))return 'Сборка';
 if(/упаков|запаков/.test(name))return 'Упаковка';
 if(/комплект/.test(name))return 'Комплектация';
 if(/отгруз/.test(name))return 'Отгрузка';
 if(/достав|водител|пробег|рейс|точек/.test(name))return 'Доставка';
 return 'Другие показатели';
}
export const factSections=[...operationGroups,'Мотивационные показатели'];
