import { sar } from './lib.jsx';
import { translate as t } from './i18n.jsx';
import { ProductImg } from './art.jsx';

export function Qty({ value, onChange }) {
  const v = Number(value) || 0;
  return (
    <div className="qty">
      <button type="button" onClick={() => onChange(Math.max(0, v - 1))} aria-label={t('أقل')}>−</button>
      <input inputMode="numeric" value={v || ''} placeholder="0" aria-label={t('الكمية')} onChange={(e) => onChange(Math.max(0, Math.min(100000, parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)))} />
      <button type="button" onClick={() => onChange(v + 1)} aria-label={t('أكثر')}>+</button>
    </div>
  );
}

/** product tiles with picture, (special) price and a quantity stepper */
export function ProductTiles({ products, lines, setLines, prices }) {
  return (
    <div className="tiles">
      {products.map((p) => {
        const special = prices?.get(p.id);
        return (
          <div key={p.id} className={`tile ${lines[p.id] ? 'on' : ''}`}>
            <ProductImg p={p} className="tile-img" />
            <div className="tile-name">{p.name}</div>
            <div className="tile-price">{sar(special ?? p.unit_price)}{special != null && <s className="muted small"> {sar(p.unit_price)}</s>}</div>
            <Qty value={lines[p.id]} onChange={(v) => setLines({ ...lines, [p.id]: v })} />
          </div>
        );
      })}
    </div>
  );
}

