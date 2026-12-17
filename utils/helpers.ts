
/**
    * Returns input number in words (in Rufiyaa and Laari by default).
    * @param {number} num - The number that you want to convert.
    * @param {string} major - The name of the currency's major unit.
    * @param {string} minor - The name of the currency's minor unit.
*/
export function numberToWords(num: number, major: string = "Rufiyaa", minor: string = "Laari") {
    
    const belowTwenty = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
    const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
    const thousands = ["", "Thousand", "Million", "Billion"];

    function helper(n: number): string {
        if (n === 0) return "";
        else if (n < 20) return belowTwenty[n] + " ";
        else if (n < 100) return tens[Math.floor(n / 10)] + " " + helper(n % 10);
        else if (n % 100 === 0) return belowTwenty[Math.floor(n / 100)] + " Hundred" + helper(n % 100);
        else return belowTwenty[Math.floor(n / 100)] + " Hundred and " + helper(n % 100);
    }

    if (num === 0) return "Zero";

    let integerPart = Math.floor(num);
    const decimalPart = Math.round((num - integerPart) * 100);

    let words = "";
    let i = 0;

    while (integerPart > 0) {
        if (integerPart % 1000 !== 0) {
            words = helper(integerPart % 1000) + thousands[i] + " " + words;
        }
        integerPart = Math.floor(integerPart / 1000);
        i++;
    }

    const decimalWords = decimalPart > 0 ? helper(decimalPart) : "";

    return `${words.trim()} ${major}` + (decimalWords ? ", " + `${decimalWords.trim()} ${minor}` : "");
}

export function formatNumberWithCommas(num: number | string, withDecimals: boolean = true) {
    const n = Number(num);
    if (!Number.isFinite(n)) return;

    return n.toLocaleString("en-US", {
        minimumFractionDigits: withDecimals ? 2 : 0,
        maximumFractionDigits: 2,
    });
}

/** Short axis label for an amount: 950, 4.5k, 12k, 1.4M. Keeps one decimal so 4,500 never reads as 5k. */
export function formatCompact(value: number): string {
    if (Math.abs(value) >= 1_000_000) return `${Number((value / 1_000_000).toFixed(1))}M`;
    if (Math.abs(value) >= 1_000) return `${Number((value / 1_000).toFixed(1))}k`;
    return value.toString();
}

/**
    * Removes duplicates from a list and returns it after that.
    * @param {string[]} original - The original list that you want to remove duplicates from.
*/
export function removeDuplicates(original: string[]) {
    const result: string[] = original.reduce((prev: string[], curr: string) => {
        if (!prev.includes(curr)) prev.push(curr);
        return prev;
    }, []);
    return result
}

export function capitalizeFirstLetter(word: string) {
    return word.charAt(0).toUpperCase() + word.slice(1);
}