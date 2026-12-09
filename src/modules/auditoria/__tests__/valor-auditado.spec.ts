import { MARCADOR_TEXTO_ALTERADO, mascararWhatsapp, valorParaAuditoria } from '../domain/valor-auditado';

describe('Funcionalidade: minimização do dado pessoal na auditoria (LGPD, RN62)', () => {
  describe('Esquema do Cenário: WhatsApp mascarado', () => {
    it.each([
      ['celular', '+5511987654321', '+55119****4321'],
      ['fixo', '+551134567890', '+55113***7890'],
    ])('Dado %s %s, então %s', (_rotulo, numero, mascarado) =>
      expect(mascararWhatsapp(numero)).toBe(mascarado),
    );

    it('E um valor fora do formato é mascarado por inteiro', () =>
      expect(mascararWhatsapp('11987')).toBe('*****'));
  });

  describe('Cenário: valores gravados na auditoria da filial', () => {
    it('Então o WhatsApp sai mascarado e a mensagem vira o marcador "alterada"', () => {
      expect(valorParaAuditoria('FILIAL', 'whatsapp', '+5511987654321')).toBe('+55119****4321');
      expect(valorParaAuditoria('FILIAL', 'whatsappMensagem', 'Oi!\nQuero o folheto.')).toBe(
        MARCADOR_TEXTO_ALTERADO,
      );
      expect(MARCADOR_TEXTO_ALTERADO).toBe('alterada');
    });

    it('E null continua null (campo ficou sem valor)', () => {
      expect(valorParaAuditoria('FILIAL', 'whatsapp', null)).toBeNull();
      expect(valorParaAuditoria('FILIAL', 'whatsappMensagem', null)).toBeNull();
    });

    it('E os outros campos e entidades não mudam', () => {
      expect(valorParaAuditoria('FILIAL', 'fusoHorario', 'America/Manaus')).toBe('America/Manaus');
      expect(valorParaAuditoria('PRODUTO', 'whatsapp', '+5511987654321')).toBe('+5511987654321');
    });
  });
});
