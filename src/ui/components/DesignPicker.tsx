import { DESIGN_INFO } from '../../character/characters/designs';
import { CHARACTER_DESIGNS, type CharacterColor, type CharacterDesignId } from '../../shared/types';
import { CharacterPreview } from './CharacterPreview';

/** Choose a character, each shown moving. */
export function DesignPicker(props: {
  value: CharacterDesignId;
  color: CharacterColor;
  onChange(design: CharacterDesignId): void;
}) {
  return (
    <div className="designs" role="radiogroup" aria-label="Character">
      {CHARACTER_DESIGNS.map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          className="design"
          aria-checked={props.value === id}
          onClick={() => props.onChange(id)}
        >
          <CharacterPreview design={id} color={props.color} size={64} state="idle" />
          <span className="design-name">{DESIGN_INFO[id].label}</span>
          <span className="design-desc">{DESIGN_INFO[id].desc}</span>
        </button>
      ))}
    </div>
  );
}
