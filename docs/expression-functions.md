# Flowloom Expression Functions

This file is generated from `StandardFunctions.registry()`. Do not edit by hand.

## String

### `upper(text: string) -> string`

Converts text to uppercase.

Example: `upper('hello')` -> `"HELLO"`

### `lower(text: string) -> string`

Converts text to lowercase.

Example: `lower('HELLO')` -> `"hello"`

### `trim(text: string) -> string`

Removes leading and trailing whitespace.

Example: `trim('  hi  ')` -> `"hi"`

### `trimStart(text: string) -> string`

Removes leading whitespace.

Example: `trimStart('  hi  ')` -> `"hi  "`

### `trimEnd(text: string) -> string`

Removes trailing whitespace.

Example: `trimEnd('  hi  ')` -> `"  hi"`

### `capitalize(text: string) -> string`

Uppercases the first character of text.

Example: `capitalize('hello world')` -> `"Hello world"`

### `titleCase(text: string) -> string`

Capitalizes the first letter of each word.

Example: `titleCase('hello world')` -> `"Hello World"`

### `split(text: string, separator: string) -> array`

Splits text by a literal separator, or into characters when separator is empty.

Example: `split('a,b,c', ',')` -> `["a","b","c"]`

### `join(items: array, separator: string) -> string`

Joins array elements into a string separated by separator.

Example: `join(['a', 'b', 'c'], '-')` -> `"a-b-c"`

### `replace(text: string, find: string, replacement: string) -> string`

Replaces all literal occurrences of find with replacement.

Example: `replace('a-b-c', '-', '_')` -> `"a_b_c"`

### `slug(text: string) -> string`

Converts text to a lowercase ASCII URL slug.

Example: `slug('Café Crème!')` -> `"cafe-creme"`

### `startsWith(text: string, prefix: string) -> boolean`

Returns true if text starts with prefix.

Example: `startsWith('flowloom', 'flow')` -> `true`

### `endsWith(text: string, suffix: string) -> boolean`

Returns true if text ends with suffix.

Example: `endsWith('flowloom', 'loom')` -> `true`

### `padStart(text: string, length: number, pad?: string) -> string`

Pads the start of text to length code points using pad (default space).

Example: `padStart('42', 5, '0')` -> `"00042"`

### `padEnd(text: string, length: number, pad?: string) -> string`

Pads the end of text to length code points using pad (default space).

Example: `padEnd('hi', 5, '.')` -> `"hi..."`

### `substring(text: string, start: number, end?: number) -> string`

Extracts a code-point slice of text using Python-style negative indices.

Example: `substring('hello', 1, 4)` -> `"ell"`

### `regexMatch(text: string, pattern: string, flags?: string) -> boolean`

Returns true if pattern matches anywhere in text.

Example: `regexMatch('Order #123', '#\\d+')` -> `true`

### `regexExtract(text: string, pattern: string, group?: number, flags?: string) -> null | string`

Extracts the matched text or capturing group from text, or null if no match.

Example: `regexExtract('Order #123', '#(\\d+)', 1)` -> `"123"`

### `regexReplace(text: string, pattern: string, replacement: string, flags?: string) -> string`

Replaces matches of pattern with replacement supporting $1 group references.

Example: `regexReplace('2026-12-18', '(\\d{4})-(\\d{2})-(\\d{2})', '$3/$2/$1')` -> `"18/12/2026"`


## Number

### `round(value: number, digits?: number) -> number`

Rounds a number using HALF_UP to the given decimal digits (-10..10, default 0).

Example: `round(2.5)` -> `3`

### `floor(value: number) -> number`

Rounds a number down toward negative infinity.

Example: `floor(2.9)` -> `2`

### `ceil(value: number) -> number`

Rounds a number up toward positive infinity.

Example: `ceil(2.1)` -> `3`

### `abs(value: number) -> number`

Returns the absolute value of a number.

Example: `abs(-7.5)` -> `7.5`

### `min(first: number | array, ...more: number) -> null | number`

Returns the smallest number from arguments or a single array.

Example: `min(5, 2, 9)` -> `2`

### `max(first: number | array, ...more: number) -> null | number`

Returns the largest number from arguments or a single array.

Example: `max(5, 2, 9)` -> `9`

### `sum(items: array) -> number`

Returns the sum of an array of numbers (0 for an empty array).

Example: `sum([1, 2, 3])` -> `6`

### `avg(items: array) -> null | number`

Returns the arithmetic mean of an array of numbers, or null if empty.

Example: `avg([2, 4, 6])` -> `4`

### `clamp(value: number, lo: number, hi: number) -> number`

Clamps value to the inclusive range [lo, hi].

Example: `clamp(15, 0, 10)` -> `10`

### `pow(base: number, exp: number) -> number`

Raises base to an integer exponent between -1000 and 1000.

Example: `pow(2, 10)` -> `1024`

### `sqrt(value: number) -> number`

Returns the square root of a non-negative number.

Example: `sqrt(81)` -> `9`

### `toNumber(value: number | string) -> number`

Converts a number or numeric string to a number.

Example: `toNumber('42.5')` -> `42.5`

### `formatNumber(value: number, decimals?: number) -> string`

Formats a number with thousands grouping and fixed decimal places (HALF_UP).

Example: `formatNumber(1234.5, 2)` -> `"1,234.50"`


## Date

### `now() -> string`

Returns the current UTC timestamp as an ISO-8601 string with milliseconds.

Example: `now()` -> `"2026-06-15T12:00:00.000Z"`

### `today(tz?: string) -> string`

Returns today's date (YYYY-MM-DD) in the given IANA time zone (default UTC).

Example: `today()` -> `"2026-06-15"`

### `parseDate(text: string, pattern?: string, tz?: string) -> string`

Parses an ISO-8601 or custom-pattern date string into an ISO-8601 timestamp.

Example: `parseDate('2026-06-15 14:30', 'yyyy-MM-dd HH:mm')` -> `"2026-06-15T14:30:00.000Z"`

### `formatDate(date: string, pattern: string, tz?: string) -> string`

Formats an ISO-8601 date string using a DateTimeFormatter pattern in Locale.ROOT.

Example: `formatDate('2026-06-15T12:30:00.000Z', 'yyyy/MM/dd HH:mm')` -> `"2026/06/15 12:30"`

### `addDays(date: string, days: number, tz?: string) -> string`

Adds calendar days in the given time zone, preserving local time across DST.

Example: `addDays('2026-06-15T12:00:00.000Z', 3)` -> `"2026-06-18T12:00:00.000Z"`

### `addHours(date: string, hours: number, tz?: string) -> string`

Adds elapsed hours to an ISO-8601 date.

Example: `addHours('2026-06-15T12:00:00.000Z', 5)` -> `"2026-06-15T17:00:00.000Z"`

### `addMinutes(date: string, minutes: number, tz?: string) -> string`

Adds elapsed minutes to an ISO-8601 date.

Example: `addMinutes('2026-06-15T12:00:00.000Z', 45)` -> `"2026-06-15T12:45:00.000Z"`

### `addMonths(date: string, months: number, tz?: string) -> string`

Adds calendar months in the given time zone, preserving local time across DST.

Example: `addMonths('2026-01-31T12:00:00.000Z', 1)` -> `"2026-02-28T12:00:00.000Z"`

### `diff(from: string, to: string, unit: string) -> number`

Returns (to - from) in days, hours, minutes, seconds, or months, truncated toward zero.

Example: `diff('2026-06-15T00:00:00.000Z', '2026-06-18T12:00:00.000Z', 'days')` -> `3`

### `startOfDay(date: string, tz?: string) -> string`

Returns the start of the day (00:00:00.000) for date in the given time zone.

Example: `startOfDay('2026-06-15T14:30:00.000Z')` -> `"2026-06-15T00:00:00.000Z"`

### `dayOfWeek(date: string, tz?: string) -> number`

Returns the ISO day of week (1 = Monday .. 7 = Sunday) in the given time zone.

Example: `dayOfWeek('2026-06-15T12:00:00.000Z')` -> `1`


## Array

### `map(items: array, fn: lambda(2)) -> array`

Transforms each element of items using fn(item, index).

Example: `map([1, 2, 3], x => x * 2)` -> `[2,4,6]`

### `filter(items: array, predicate: lambda(2)) -> array`

Keeps elements for which predicate(item, index) is truthy.

Example: `filter([1, 2, 3, 4], x => x > 2)` -> `[3,4]`

### `find(items: array, predicate: lambda(2)) -> any | null`

Returns the first element matching predicate(item, index), or null if none.

Example: `find([1, 2, 3], x => x > 1)` -> `2`

### `some(items: array, predicate: lambda(2)) -> boolean`

Returns true if predicate(item, index) is truthy for at least one element.

Example: `some([1, 2, 3], x => x == 2)` -> `true`

### `every(items: array, predicate: lambda(2)) -> boolean`

Returns true if predicate(item, index) is truthy for every element.

Example: `every([2, 4, 6], x => x % 2 == 0)` -> `true`

### `reduce(items: array, fn: lambda(2), initial: any) -> any`

Folds items left-to-right with fn(acc, item) starting from initial.

Example: `reduce([1, 2, 3], (acc, x) => acc + x, 0)` -> `6`

### `sortBy(items: array, keyFn: lambda(2), direction?: string) -> array`

Stably sorts items by a numeric or string key in 'asc' (default) or 'desc' order.

Example: `sortBy([{n: 2}, {n: 1}], x => x.n)` -> `[{"n":1},{"n":2}]`

### `sort(items: array, direction?: string) -> array`

Sorts an array of all numbers or all strings in 'asc' (default) or 'desc' order.

Example: `sort([3, 1, 2])` -> `[1,2,3]`

### `unique(items: array) -> array`

Removes duplicate elements using deep structural equality, keeping the first occurrence.

Example: `unique([1, 2, 1, 3, 2])` -> `[1,2,3]`

### `first(items: array) -> any | null`

Returns the first element of items, or null if empty.

Example: `first([10, 20])` -> `10`

### `last(items: array) -> any | null`

Returns the last element of items, or null if empty.

Example: `last([10, 20])` -> `20`

### `pluck(items: array, field: string) -> array`

Extracts field from each object in items (null when missing).

Example: `pluck([{name: 'A'}, {name: 'B'}], 'name')` -> `["A","B"]`

### `flatten(items: array) -> array`

Flattens nested arrays by one level.

Example: `flatten([[1, 2], [3], 4])` -> `[1,2,3,4]`

### `range(start: number, end: number, step?: number) -> array`

Generates integers from start (inclusive) to end (exclusive) with step (default 1).

Example: `range(1, 5)` -> `[1,2,3,4]`

### `chunk(items: array, size: number) -> array`

Splits items into consecutive chunks of at most size elements (size >= 1).

Example: `chunk([1, 2, 3, 4, 5], 2)` -> `[[1,2],[3,4],[5]]`

### `groupBy(items: array, keyFn: lambda(2)) -> object`

Groups items into an object keyed by the text form of keyFn(item, index).

Example: `groupBy([{k: 'a', v: 1}, {k: 'a', v: 2}], x => x.k)` -> `{"a":[{"k":"a","v":1},{"k":"a","v":2}]}`

### `reverse(items: array) -> array`

Returns a new array with elements in reverse order.

Example: `reverse([1, 2, 3])` -> `[3,2,1]`

### `concat(first: array, second: array, ...more: array) -> array`

Concatenates two or more arrays into a new array.

Example: `concat([1, 2], [3, 4])` -> `[1,2,3,4]`

### `indexOf(items: array, value: any) -> number`

Returns the index of value in items using deep equality, or -1 if not found.

Example: `indexOf(['a', 'b', 'c'], 'b')` -> `1`


## Object

### `keys(obj: object) -> array`

Returns an array of the object's keys in insertion order.

Example: `keys({a: 1, b: 2})` -> `["a","b"]`

### `values(obj: object) -> array`

Returns an array of the object's values in insertion order.

Example: `values({a: 1, b: 2})` -> `[1,2]`

### `entries(obj: object) -> array`

Returns an array of {key, value} objects for each entry.

Example: `entries({a: 1})` -> `[{"key":"a","value":1}]`

### `pick(obj: object, keys: array) -> object`

Returns a new object containing only the specified keys.

Example: `pick({a: 1, b: 2, c: 3}, ['a', 'c'])` -> `{"a":1,"c":3}`

### `omit(obj: object, keys: array) -> object`

Returns a new object with the specified keys removed.

Example: `omit({a: 1, b: 2, c: 3}, ['b'])` -> `{"a":1,"c":3}`

### `merge(first: object, second: object, ...more: object) -> object`

Shallow-merges two or more objects into a new object; later keys win.

Example: `merge({a: 1, b: 2}, {b: 3, c: 4})` -> `{"a":1,"b":3,"c":4}`

### `has(obj: object, key: string) -> boolean`

Returns true if obj contains key (even if its value is null).

Example: `has({a: null}, 'a')` -> `true`

### `get(obj: object, path: string, defaultValue?: any) -> any | null`

Reads a nested value by path ('a.b[0].c'), returning defaultValue (default null) if missing.

Example: `get({a: {b: [10, 20]}}, 'a.b[1]', 0)` -> `20`


## JSON

### `toJson(value: any, pretty?: boolean) -> string`

Serializes a value to compact or 2-space indented JSON.

Example: `toJson({a: 1})` -> `"{\"a\":1}"`

### `parseJson(text: string) -> any`

Parses a JSON string into a value (max depth 64, duplicate keys rejected).

Example: `parseJson('{"a":1}')` -> `{"a":1}`


## Utility

### `base64Encode(text: string) -> string`

Encodes UTF-8 text as standard Base64.

Example: `base64Encode('hello')` -> `"aGVsbG8="`

### `base64Decode(text: string) -> string`

Decodes standard Base64 into a valid UTF-8 string.

Example: `base64Decode('aGVsbG8=')` -> `"hello"`

### `urlEncode(text: string) -> string`

Percent-encodes UTF-8 text for use in URLs.

Example: `urlEncode('a b&c=1')` -> `"a%20b%26c%3D1"`

### `urlDecode(text: string) -> string`

Decodes percent-encoded UTF-8 URL text.

Example: `urlDecode('a%20b%26c%3D1')` -> `"a b&c=1"`

### `hash(text: string, algorithm: string) -> string`

Computes lowercase hex digest using md5, sha1, sha256, or sha512.

Example: `hash('hello', 'sha256')` -> `"2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"`

### `length(value: string | array | object) -> number`

Returns code-point length of a string, element count of an array, or key count of an object.

Example: `length('hello')` -> `5`

### `contains(container: string | array, item: any) -> boolean`

Checks if a string contains a substring or an array contains an element (deep equality).

Example: `contains([1, 2, 3], 2)` -> `true`

### `type(value: any | null) -> string`

Returns the runtime type name: null, boolean, number, string, array, or object.

Example: `type(null)` -> `"null"`

### `isEmpty(value: any | null) -> boolean`

Returns true for null, empty string, empty array, or empty object; false otherwise.

Example: `isEmpty([])` -> `true`

### `toString(value: any | null) -> string`

Converts any value to its template text form (null becomes empty string).

Example: `toString(42)` -> `"42"`

