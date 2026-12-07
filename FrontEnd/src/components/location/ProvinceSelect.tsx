import React, { useEffect, useState } from "react";
import { Select, Spin, Empty } from "antd";
import type { SelectProps } from "antd";
import { locationService } from "../../services/location.service";
import type { Province } from "../../types/location";

export interface ProvinceSelectProps extends Omit<SelectProps, "options" | "onChange" | "value"> {
  value?: string;
  onChange?: (provinceCode: string | undefined, province?: Province) => void;
  onProvinceChange?: (province?: Province) => void;
}

const normalizeStr = (str: string) =>
  str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();

export const ProvinceSelect: React.FC<ProvinceSelectProps> = ({
  value,
  onChange,
  onProvinceChange,
  placeholder = "Chọn Tỉnh / Thành phố",
  disabled = false,
  allowClear = true,
  ...rest
}) => {
  const [provinces, setProvinces] = useState<Province[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);
    locationService
      .getProvinces()
      .then((data) => {
        if (mounted) {
          setProvinces(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (mounted) {
          setError(err?.message || "Không thể tải danh sách tỉnh/thành");
          setLoading(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleChange = (selectedCode?: string) => {
    const selected = provinces.find((p) => p.code === selectedCode);
    onChange?.(selectedCode, selected);
    onProvinceChange?.(selected);
  };

  const filterOption = (input: string, option?: { label: string; value: string; searchKey: string }) => {
    if (!input || !option) return true;
    const normInput = normalizeStr(input);
    const normSearch = normalizeStr(option.searchKey || option.label || "");
    return normSearch.includes(normInput);
  };

  return (
    <Select
      showSearch
      allowClear={allowClear}
      disabled={disabled || loading}
      placeholder={loading ? "Đang tải tỉnh/thành..." : placeholder}
      value={value || undefined}
      onChange={handleChange}
      filterOption={filterOption as any}
      notFoundContent={loading ? <Spin size="small" /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={error || "Không tìm thấy tỉnh/thành"} />}
      options={provinces.map((p) => ({
        value: p.code,
        label: p.name,
        searchKey: `${p.name} ${p.fullName} ${p.code}`,
      }))}
      {...rest}
    />
  );
};
