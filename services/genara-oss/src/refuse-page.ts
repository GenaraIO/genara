import { NotFoundException } from '@nestjs/common';

/** A page of the web app: packages/frontend serves it, on its own address and not on this API. */
export function refusePage(): never {
  throw new NotFoundException('This is a page of the web app; `genara studio` opens it.');
}
