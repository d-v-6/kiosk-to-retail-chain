export function normalizeSearchTerm(value:string|undefined):string {return (value??'').trim().toLocaleLowerCase('ru')}
export function matchesSearchTerm(term:string,values:readonly string[]):boolean {return !term||values.some(value=>value.toLocaleLowerCase('ru').includes(term))}
