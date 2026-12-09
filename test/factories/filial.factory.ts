import type { EnderecoFilial } from '../../src/modules/filiais/domain/endereco';
import type { AppDeTeste } from '../helpers/app-de-teste';
import { umEnderecoDto } from './endereco-filial.factory';

export interface FilialCriada {
  id: string;
  codigoPublico: string;
  sePanfleto: boolean;
  fusoHorario: string;
  endereco: EnderecoFilial | null;
  /** RN62: null quando a filial não tem WhatsApp (padrão). Preenchido pela FilialView (W2). */
  whatsapp: string | null;
  whatsappMensagem: string | null;
}

/** Cria uma filial pela rota real do painel. */
export async function criarFilial(
  app: AppDeTeste,
  token: string,
  dados: {
    nome?: string;
    endereco?: Record<string, unknown>;
    fusoHorario?: string;
    sePanfleto?: boolean;
    /** RN62: omitido por padrão (a filial nasce sem WhatsApp, null no banco). */
    whatsapp?: string | null;
    whatsappMensagem?: string | null;
  } = {},
): Promise<FilialCriada> {
  const resposta = await app
    .http()
    .post('/v1/painel/filiais')
    .set('Authorization', `Bearer ${token}`)
    .send({ nome: 'Centro', endereco: umEnderecoDto(), ...dados })
    .expect(201);
  return resposta.body;
}
