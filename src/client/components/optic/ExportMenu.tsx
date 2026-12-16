import {
  CaretDownIcon,
  CopyIcon,
  DownloadSimpleIcon,
  FileXlsIcon,
  TableIcon,
} from "@phosphor-icons/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";

type Format = "csv" | "excel" | "sheets";

const FORMATS: Record<
  Format,
  { label: string; icon: typeof DownloadSimpleIcon }
> = {
  csv: { label: "CSVをダウンロード", icon: DownloadSimpleIcon },
  excel: { label: "Excel形式でダウンロード", icon: FileXlsIcon },
  sheets: { label: "Google スプレッドシートへ出力", icon: TableIcon },
};

/**
 * The one export menu. The label names what is exported ("Export 149
 * keywords"); the trigger is a labelled secondary button in a panel head, a
 * quiet button in the selection dock, or an icon in a tight header.
 */
export function ExportMenu({
  label,
  onExport,
  onExportAllCsv,
  formats = ["csv", "excel", "sheets"],
  onCopy,
  copyLabel = "コピー",
  trigger = "button",
  disabled = false,
}: {
  label: string;
  onExport: (format: Format) => void;
  formats?: Format[];
  onExportAllCsv?: () => void;
  /** Adds a copy item under a separator. */
  onCopy?: () => void;
  copyLabel?: string;
  trigger?: "button" | "dock" | "icon";
  disabled?: boolean;
}) {
  const triggerEl =
    trigger === "button" ? (
      <button type="button" className="o-btn o-btn-secondary o-sm" />
    ) : trigger === "dock" ? (
      <button type="button" className="o-btn o-btn-quiet" />
    ) : (
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm o-icon-btn"
        aria-label={label}
      />
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger disabled={disabled} render={triggerEl}>
        <DownloadSimpleIcon aria-hidden />
        {trigger === "icon" ? null : (
          <span className={trigger === "dock" ? "o-t" : "o-export-label"}>
            エクスポート
          </span>
        )}
        {trigger === "button" ? <CaretDownIcon aria-hidden /> : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={trigger === "dock" ? "top" : "bottom"}
        align={trigger === "dock" ? "center" : "end"}
        sideOffset={trigger === "dock" ? 12 : 8}
        className="w-60 p-1.5"
      >
        {onExportAllCsv ? (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel>全件を再取得（API利用あり）</DropdownMenuLabel>
              <DropdownMenuItem onClick={onExportAllCsv}>
                <DownloadSimpleIcon aria-hidden />
                {FORMATS.csv.label}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuGroup>
          <DropdownMenuLabel>{label}</DropdownMenuLabel>
          {formats.map((format) => {
            const Icon = FORMATS[format].icon;
            return (
              <DropdownMenuItem key={format} onClick={() => onExport(format)}>
                <Icon aria-hidden />
                {FORMATS[format].label}
              </DropdownMenuItem>
            );
          })}
          {onCopy ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onCopy}>
                <CopyIcon aria-hidden />
                {copyLabel}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
