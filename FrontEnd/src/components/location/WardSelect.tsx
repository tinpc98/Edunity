import React, { useEffect, useState } from "react";
import { Select, Spin, Empty } from "antd";
import type { SelectProps } from "antd";
import { locationService } from "../../services/location.service";
import type { Ward } from "../../types/location";

export interface WardSelectProps extends Omit<SelectProps, "options" | "onChange" | "value"> {
  provinceCode?: string;
  value?: string | string[];
  mode?: "multiple" | "tags";
  onChange?: (wardCode: any, ward?: Ward | Ward[]) => void;
  onWardChange?: (ward?: Ward | Ward[]) => void;
}

const normalizeStr = (str: string) =>
  str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();

export const WardSelect: React.FC<WardSelectProps> = ({
  provinceCode,
  value,
  mode,
  onChange,
  onWardChange,
  placeholder = "Chọn Xã / Phường",
  disabled = false,
  allowClear = true,
  ...rest
}) => {
  const [wards, setWards] = useState<Ward[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    if (!provinceCode) {
      setWards([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    locationService
      .getWards(provinceCode)
      .then((data) => {
        if (mounted) {
          setWards(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (mounted) {
          setError(err?.message || "Không thể tải danh sách xã/phường");
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [provinceCode]);

  const handleChange = (selectedVal: any) => {
    if (mode === "multiple" || Array.isArray(selectedVal)) {
      const selectedArr = wards.filter((w) => (selectedVal as string[]).includes(w.code));
      onChange?.(selectedVal, selectedArr);
      onWardChange?.(selectedArr);
    } else {
      const selected = wards.find((w) => w.code === selectedVal);
      onChange?.(selectedVal, selected);
      onWardChange?.(selected);
    }
  };

  const filterOption = (input: string, option?: { label: string; value: string; searchKey: string }) => {
    if (!input || !option) return true;
    const normInput = normalizeStr(input);
    const normSearch = normalizeStr(option.searchKey || option.label || "");
    return normSearch.includes(normInput);
  };

  const isDisabled = disabled || !provinceCode || loading;
  const placeholderText = !provinceCode
    ? "Vui lòng chọn Tỉnh/Thành trước"
    : loading
    ? "Đang tải xã/phường..."
    : placeholder;

  return (
    <Select
      mode={mode}
      showSearch
      allowClear={allowClear}
      disabled={isDisabled}
      placeholder={placeholderText}
      value={value || undefined}
      onChange={handleChange}
      filterOption={filterOption as any}
      notFoundContent={
        loading ? (
          <Spin size="small" />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={!provinceCode ? "Vui lòng chọn Tỉnh/Thành trước" : error || "Không tìm thấy xã/phường"}
          />
        )
      }
      options={wards.map((w) => ({
        value: w.code,
        label: w.name,
        searchKey: `${w.name} ${w.fullName} ${w.code}`,
      }))}
      {...rest}
    />
  );
};
