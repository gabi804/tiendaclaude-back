import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/**
 * Los invitados (sin sesión) identifican su carrito con un UUID que el
 * frontend genera y persiste en localStorage, enviado en este header.
 */
export const GuestSessionToken = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest();
    return request.headers['x-session-token'];
  },
);
