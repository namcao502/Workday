// Lower case without accents, so "dinh" finds "Đinh" and "cham cong" finds "Chấm công".
export function plainText(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
}
