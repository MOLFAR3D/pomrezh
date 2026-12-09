import { describe, expect, it } from 'vitest';
import { diffVersions, extractSpeakers, outline, parseScript } from '../../src/lib/parseScript';

let n = 0;
const id = () => `b${++n}`;

const SAMPLE = `ДІЯ ПЕРША

Сцена 1

(Кімната. Вечір.)

ОЛЕНА. Він знову спізнюється.

МАРКО: А якщо не прийде?

Ява 2

ОЛЕНА (тихо). Тоді чекатиму.`;

describe('parseScript', () => {
  it('розпізнає дії, сцени (кирилиця), ремарки й репліки', () => {
    const blocks = parseScript(SAMPLE, id);
    expect(blocks.map((b) => b.type)).toEqual(['act', 'scene', 'direction', 'dialogue', 'dialogue', 'scene', 'dialogue']);
    expect(blocks[3]!.speaker).toBe('ОЛЕНА');
    expect(blocks[4]!.speaker).toBe('МАРКО');
    expect(extractSpeakers(blocks)).toEqual(expect.arrayContaining(['ОЛЕНА', 'МАРКО']));
  });

  it('не плутає слово, що лише починається на «сцена»', () => {
    const blocks = parseScript('Сценарист довго мовчав, дивлячись у вікно, і нічого не казав.', id);
    expect(blocks[0]!.type).not.toBe('scene');
  });

  it('будує зміст з дій і сцен', () => {
    const o = outline(parseScript(SAMPLE, id));
    expect(o.map((x) => x.type)).toEqual(['act', 'scene', 'scene']);
  });

  it('Markdown-заголовки стають діями та сценами', () => {
    const b = parseScript('# Дія 1\n\n## Сцена 1\n\nТекст.', id, true);
    expect(b.slice(0, 2).map((x) => x.type)).toEqual(['act', 'scene']);
  });

  it('порожній текст дає порожній список', () => {
    expect(parseScript('   \n\n ', id)).toEqual([]);
  });
});

describe('diffVersions', () => {
  it('позначає змінені, додані й вилучені блоки за id', () => {
    const a = [
      { id: '1', type: 'text' as const, text: 'а' },
      { id: '2', type: 'text' as const, text: 'б' },
      { id: '3', type: 'text' as const, text: 'в' },
    ];
    const b = [
      { id: '1', type: 'text' as const, text: 'а' },
      { id: '4', type: 'text' as const, text: 'нове' },
      { id: '3', type: 'text' as const, text: 'в змінене' },
    ];
    expect(diffVersions(a, b).map((r) => r.kind)).toEqual(['same', 'removed', 'added', 'changed']);
  });
});
