import { describe, expect, it } from 'vitest';
import { changeWheel, cleanGrade, parseGallery, scopeBins, SCOPE_H, SCOPE_W, vectorAt, wheelPoint, ZERO } from '../../src/shared/colorStudio';
import { gradeActive, gradePixel, gradeTable, applyTable, GRADE_N, TONES } from '../../src/shared/grade';
import { DEFAULT_COLOR } from '../../src/shared/defaults';

const red = { x: .6, y: 0, l: 0 };
describe('Color Studio — колёса и оттенки кожи', () => {
  it('круги ограничены, нулевой круг не включает рендер, сброс сохраняет остальные правки', () => {
    const w = wheelPoint({ x: 3, y: 4, l: -2 });
    expect(w).toEqual({ x: .6, y: .8, l: -1 });
    expect(gradeActive({wheels:{midtones: ZERO}})).toBe(false);
    expect(gradeActive({skin:1})).toBe(false);
    expect(changeWheel(undefined, 'shadows', ZERO)).toBeUndefined();
    const g = changeWheel({ skin:.5, hsl:{red:{s:1,h:0,l:0}} }, 'midtones', red);
    expect(changeWheel(g, 'midtones', ZERO)).toEqual({ skin:.5, hsl:{red:{s:1,h:0,l:0}} });
    expect(cleanGrade({wheels:{},skin:0})).toBeUndefined();
  });

  it('каждому кругу соответствует свой диапазон, яркость независима', () => {
    for (const [i, tone] of TONES.entries()) {
      const g = changeWheel({}, tone, red)!;
      expect(gradeActive(g)).toBe(true);
      const levels = [0,.5,1].map((v) => gradePixel(g,null,[v,v,v]));
      expect(levels[i][0]).toBeGreaterThan(levels[i][1]);
      for (let j = 0; j < 3; j++) if (i !== j) expect(levels[j][0]).toBeCloseTo(levels[j][1]);
    }
    const raised = changeWheel({}, 'midtones', {...ZERO, l: .4})!;
    expect(gradePixel(raised,null,[.5,.5,.5])[1]).toBeCloseTo(.6);
    const [r,g,b] = gradePixel(changeWheel({}, 'midtones', red)!, null,[.5,.5,.5]);
    expect(.2126*r+.7152*g+.0722*b).toBeCloseTo(.5,6);
  });

  it('защита восстанавливает цветность тёплого оттенка, оставляет яркость и не затрагивает синий', () => {
    const bare = changeWheel({}, 'midtones', {...red,l:.3})!;
    const skin = { ...bare, skin:1 };
    const [r,g,b] = gradePixel(skin,null,[.72,.5,.37]);
    expect(r-g).toBeCloseTo(.22,5); expect(g-b).toBeCloseTo(.13,5);
    expect(g).toBeGreaterThan(.5);
    expect(gradePixel(skin,null,[.3,.5,.8])).toEqual(gradePixel(bare,null,[.3,.5,.8]));
  });

  it('общая 3D-таблица с кривыми и кругами совпадает с формулой', () => {
    const grade = changeWheel({curves:{g:[{x:0,y:.05},{x:1,y:.88}]}}, 'highlights', red)!;
    const table = gradeTable(grade,null);
    const p = gradePixel(grade,null,[175/255,189/255,201/255]);
    applyTable(table,GRADE_N,175,189,201).forEach((v,i)=>expect(Math.abs(v-255*p[i])).toBeLessThan(2));
  });

  it('загружает не более четырёх вариантов и отбрасывает повреждённые слоты', () => {
    const a = {color: DEFAULT_COLOR,grade: {wheels:{midtones:red}}};
    expect(parseGallery(JSON.stringify([a,{color:{}},{...a,grade:{curves:{all:'oops'}}},null,a]))).toEqual([a,null,null,null]);
    expect(parseGallery('broken')).toEqual([null,null,null,null]);
  });
});

describe('Измерительные приборы', () => {
  const d = new Uint8ClampedArray([255,0,0,255,255,255,255,255,0,0,0,255,0,255,0,0]);
  it('RGB Parade сохраняет положение, разделяет каналы и игнорирует прозрачность', () => {
    const b = scopeBins('parade',d,4);
    expect(b.reduce((a,v)=>a+v,0)).toEqual(9);
    expect(b[0]).toBe(1);
    expect(b[SCOPE_W*(SCOPE_H-1)+SCOPE_W/3]).toBe(1);
  });
  it('Waveform показывает чёрный внизу, белый вверху, красный около 21%', () => {
    const b = scopeBins('wave',d,4);
    expect(b[Math.round(.7874*(SCOPE_H-1))*SCOPE_W]).toBe(1);
    expect(b[SCOPE_W/4]).toBe(1);
    expect(b[SCOPE_W*(SCOPE_H-1)+SCOPE_W/2]).toBe(1);
  });
  it('Векторскоп собирает нейтраль в центре, хрому красного — слева вверху', () => {
    const b = scopeBins('vector',d,4);
    expect(b[(SCOPE_H+1)*SCOPE_H/2]).toBe(2);
    const [x,y] = vectorAt(255,0,0);
    expect(x).toBeLessThan(SCOPE_H/2);expect(y).toBeLessThan(SCOPE_H/2);
    expect(b[y*SCOPE_H+x]).toBe(1);
  });
});
