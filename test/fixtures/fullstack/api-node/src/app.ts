import express from 'express';
import healthRouter from './routes/health';

const app = express();
app.use('/internal', healthRouter);
app.get('/ping', (_req, res) => res.send('pong'));
export default app;
