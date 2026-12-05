export function hasRGLocation(p: { latitude?: number | null; longitude?: number | null }) {
  const { latitude: lat, longitude: lng } = p;
  return typeof lat === "number" && typeof lng === "number" &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);
}

export function missingRGLocation(number: string) {
  return `Imóvel nº ${number} sem GPS válido. No local, abra o boletim e toque em “Georref.” na linha do imóvel.`;
}
