import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { LegalDocument } from '../../types/platform';

interface LegalDocModalProps {
  document: LegalDocument | null;
  onClose: () => void;
}

export function LegalDocModal({ document, onClose }: LegalDocModalProps) {
  if (!document) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#351A19]/75 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-doc-title"
    >
      <div className="bg-[#FFF9F2] text-[#34201D] border border-[#C6A16B]/45 max-w-2xl w-full max-h-[85vh] flex flex-col rounded-sm overflow-hidden">
        <div className="px-6 py-5 border-b border-[#49302A]/12 flex items-start justify-between gap-4">
          <div>
            <p className="text-[11px] tracking-[0.18em] uppercase text-[#A98A60]">
              Правовая документация · Версия {document.version}
            </p>
            <h2 id="legal-doc-title" className="font-editorial text-2xl sm:text-3xl text-[#34201D] mt-1">
              {document.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 inline-flex items-center justify-center text-[#78645A] hover:text-[#34201D] shrink-0 cursor-pointer"
            aria-label="Закрыть документ"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {document.requiresLawyerApproval && (
            <div className="flex items-start gap-3 p-4 bg-[#E8D59A]/30 border border-[#A36A2A]/30 rounded-sm text-[13px] text-[#49302A]">
              <AlertTriangle className="w-4 h-4 text-[#A36A2A] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Документ находится в статусе технического шаблона. Перед коммерческим запуском
                требуется внесение фактических реквизитов продавца и согласование с юристом.
              </p>
            </div>
          )}

          <div className="text-[14px] leading-[1.8] text-[#49302A] whitespace-pre-line">
            {document.content}
          </div>
        </div>
      </div>
    </div>
  );
}
