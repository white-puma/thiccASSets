import { randomUUID } from 'node:crypto';

let moment = 0;
let place = 0;

/**
 * A UUIDv7. These sort by when they were made, which keeps indexes compact and paging simple.
 * Node's own ones are in any order within a millisecond, and much can be added in one. Here the
 * twelve bits after the time count upwards, as in section 6.2 of RFC 9562.
 */
export function newId(): string {
  const now = Date.now();
  if (now > moment) {
    moment = now;
    place = 0;
  } else if (++place > 0xfff) {
    moment++;
    place = 0;
  }
  const time = moment.toString(16).padStart(12, '0');
  const count = place.toString(16).padStart(3, '0');
  return `${time.slice(0, 8)}-${time.slice(8)}-7${count}-${randomUUID().slice(19)}`;
}
