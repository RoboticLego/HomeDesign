import { Router } from 'express';
import { z } from 'zod';
import { buildDevicePlan } from '../devicePlan';
import { SensorNodeSchema, SpaceConfigSchema } from '../schemas';
import { parse } from '../validate';

// Stateless engine endpoint: preview a device plan without saving anything.
export const engine = Router();

engine.post('/calculate', (req, res) => {
  const body = parse(
    z.object({ config: SpaceConfigSchema, nodes: z.array(SensorNodeSchema).optional() }),
    req.body
  );
  res.json(buildDevicePlan(body.config, body.nodes));
});
