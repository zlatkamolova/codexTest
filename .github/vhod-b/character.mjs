export const characterName = "Десислава";
export const apartment = 7;
export const characterTrait = "Няма връзка с часовете.";
export const author = `${characterName} (ап. ${apartment})`;

export function isCharacter(name) {
  const normalized = name.normalize('NFKC').trim().toLowerCase().replace(/[\s(),.]+/gu, '');
  const firstName = characterName.toLowerCase();
  return normalized === firstName || normalized === `${firstName}ап${apartment}`;
}
