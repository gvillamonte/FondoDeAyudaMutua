import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Error interno del servidor';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exResponse = exception.getResponse();
      if (typeof exResponse === 'string') {
        message = exResponse;
      } else if (Array.isArray((exResponse as any)?.message)) {
        message = (exResponse as any).message.join('. ');
      } else {
        message = (exResponse as any)?.message?.toString() || exception.message;
      }
    } else if (exception instanceof Error) {
      const rawMsg = exception.message || '';
      const metaMsg = String((exception as any)?.meta?.message || '');
      const combined = `${rawMsg} ${metaMsg}`;

      if (/2627|2601|UNIQUE KEY|duplicate key|UQ_/i.test(combined)) {
        status = HttpStatus.CONFLICT;
        message = 'El registro o número ingresado ya existe en el sistema.';
      } else if (/547|REFERENCE constraint|FOREIGN KEY/i.test(combined)) {
        status = HttpStatus.CONFLICT;
        message = 'No se puede completar la operación porque existen registros vinculados.';
      } else if (/515|Cannot insert the value NULL/i.test(combined)) {
        status = HttpStatus.BAD_REQUEST;
        message = 'Faltan datos obligatorios para completar la operación.';
      } else {
        message = rawMsg || 'Ocurrió un error inesperado al procesar la solicitud.';
      }
    }

    if (status >= 500) {
      // Registrar detalle completo en servidor para diagnóstico
      console.error('[HttpExceptionFilter 500]', exception);
    }

    response.status(status).json({
      success: false,
      data: null,
      error: message,
      message,
      timestamp: new Date().toISOString(),
    });
  }
}
