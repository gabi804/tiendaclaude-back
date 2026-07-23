import * as Joi from 'joi';

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().default(3000),
  FRONTEND_URL: Joi.string().uri().required(),
  BACKEND_URL: Joi.string().uri().optional(),

  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().default(3306),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().allow('').required(),
  DB_DATABASE: Joi.string().required(),

  JWT_ACCESS_SECRET: Joi.string().min(20).required(),
  JWT_ACCESS_EXPIRATION_SECONDS: Joi.number().default(900), // 15 minutos
  JWT_REFRESH_SECRET: Joi.string().min(20).required(),
  JWT_REFRESH_EXPIRATION_SECONDS: Joi.number().default(604800), // 7 días

  MP_ACCESS_TOKEN: Joi.string().required(),
  MP_WEBHOOK_SECRET: Joi.string().required(),

  JWT_RESET_SECRET: Joi.string().min(20).required(),
  JWT_RESET_EXPIRATION_SECONDS: Joi.number().default(1800), // 30 minutos
});
