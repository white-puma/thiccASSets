import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** The box for searching assets. */
export function SearchField({
  value,
  onChange,
  onSubmit,
  plain = false,
}: {
  /** Without the list of everything it searches, for guests. */
  plain?: boolean;
  value: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
}) {
  const { t } = useTranslation();
  return (
    <search className="min-w-60 flex-1">
      <form
        className="relative"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <Search
          aria-hidden
          className="pointer-events-none absolute top-3 left-3 size-5 text-muted"
        />
        <input
          type="search"
          aria-label={t('assets.search')}
          placeholder={t('assets.search')}
          title={plain ? undefined : t('assets.searchHelp')}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="min-h-11 w-full rounded-lg border border-field bg-panel pr-3 pl-10 placeholder:text-muted"
        />
      </form>
    </search>
  );
}
