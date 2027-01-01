# Same results on every device

The same seed, database, commands and engine version must produce the same career in every supported browser and in Node, because careers are exported between devices and failing seeds are replayed in headless tests. JavaScript leaves the precision of functions such as `Math.sin`, `Math.exp`, `Math.log` and `Math.pow` to each engine, so simulation code does not use them or the `**` operator. It also avoids `Math.random()`, `Date` and `Intl`, whose results depend on the moment or the device.

## Considered Options

- **Same results only on the same browser**: simpler, but an exported career could diverge after moving to another device.

## Consequences

- The match engine needs its own versions of these functions when it requires trigonometry or exponentials.
- A test rejects the banned functions in simulation packages.
