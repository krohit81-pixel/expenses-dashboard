type AirlineColours = { gradient: string; accent: string };

const atlas: AirlineColours = {
  gradient: "linear-gradient(135deg, #221649, #4e3480)",
  accent: "#ddd1ff",
};
const airlines: Record<string, AirlineColours> = {
  SQ: {
    gradient: "linear-gradient(135deg, #071d40, #12386c)",
    accent: "#ffce71",
  },
  "6E": {
    gradient: "linear-gradient(135deg, #0a207a, #233fbd)",
    accent: "#d9e8ff",
  },
  AI: {
    gradient: "linear-gradient(135deg, #481331, #9f1639)",
    accent: "#ffd08a",
  },
  EK: {
    gradient: "linear-gradient(135deg, #570b18, #a1182a)",
    accent: "#fff2df",
  },
  QR: {
    gradient: "linear-gradient(135deg, #3c0b25, #762346)",
    accent: "#f4d9e6",
  },
  CX: {
    gradient: "linear-gradient(135deg, #063338, #095760)",
    accent: "#cbf2ed",
  },
  BA: {
    gradient: "linear-gradient(135deg, #0b213f, #1b447d)",
    accent: "#ffbbc3",
  },
  EY: {
    gradient: "linear-gradient(135deg, #27211c, #504231)",
    accent: "#f3d79c",
  },
  TR: {
    gradient: "linear-gradient(135deg, #1e1c18, #3c331b)",
    accent: "#ffd524",
  },
};

const nameCodes = new Map([
  ["singaporeairlines", "SQ"],
  ["singaporeair", "SQ"],
  ["indigo", "6E"],
  ["indigoairlines", "6E"],
  ["airindia", "AI"],
  ["emirates", "EK"],
  ["qatarairways", "QR"],
  ["cathaypacific", "CX"],
  ["britishairways", "BA"],
  ["etihad", "EY"],
  ["etihadairways", "EY"],
  ["scoot", "TR"],
]);

export function airlineColours(
  airline: string,
  flightNumber: string,
): AirlineColours {
  const nameCode = nameCodes.get(
    airline.toLowerCase().replace(/[^a-z0-9]/g, ""),
  );
  const flightCode = /^([A-Z0-9]{2})\s*[-–—]?\s*\d/i
    .exec(flightNumber.trim())?.[1]
    .toUpperCase();
  return airlines[nameCode ?? flightCode ?? ""] ?? atlas;
}
