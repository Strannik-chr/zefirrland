import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Произошла непредвиденная ошибка интерфейса.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('ZEFIRELLE ErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F7EDE3] text-[#34201D] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#FFF9F2] border border-[#49302A]/15 p-8 rounded-md text-center space-y-4">
            <p className="text-xs tracking-[0.2em] text-[#A98A60] uppercase">ZEFIRELLE</p>
            <h1 className="font-editorial text-3xl text-[#34201D]">
              Не удалось отобразить раздел
            </h1>
            <p className="text-sm text-[#78645A] leading-relaxed">
              Возникла ошибка при обработке данных. Попробуйте обновить страницу или вернуться на главную.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-6 py-2.5 bg-[#541426] text-[#F9EFE5] text-sm font-medium rounded-sm hover:bg-[#76263B] transition-colors cursor-pointer"
            >
              Обновить страницу
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
