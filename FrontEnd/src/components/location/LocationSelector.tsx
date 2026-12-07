import React from "react";
import { Row, Col } from "antd";
import { ProvinceSelect } from "./ProvinceSelect";
import { WardSelect } from "./WardSelect";
import type { Province, Ward, LocationValue } from "../../types/location";

export interface LocationSelectorProps {
  value?: LocationValue;
  onChange?: (value: LocationValue) => void;
  disabled?: boolean;
  provinceSpan?: number;
  wardSpan?: number;
  gutter?: [number, number] | number;
  provincePlaceholder?: string;
  wardPlaceholder?: string;
}

export const LocationSelector: React.FC<LocationSelectorProps> = ({
  value = {},
  onChange,
  disabled = false,
  provinceSpan = 12,
  wardSpan = 12,
  gutter = [16, 16],
  provincePlaceholder = "Tỉnh / Thành phố",
  wardPlaceholder = "Xã / Phường",
}) => {
  const handleProvinceChange = (provinceCode?: string, province?: Province) => {
    // When province changes, ward MUST reset
    onChange?.({
      provinceCode: provinceCode || undefined,
      provinceName: province?.name || undefined,
      wardCode: undefined,
      wardName: undefined,
    });
  };

  const handleWardChange = (wardCode?: string, ward?: Ward | Ward[]) => {
    const singleWard = Array.isArray(ward) ? ward[0] : ward;
    onChange?.({
      ...value,
      wardCode: wardCode || undefined,
      wardName: singleWard?.name || undefined,
    });
  };

  return (
    <Row gutter={gutter}>
      <Col xs={24} sm={provinceSpan}>
        <ProvinceSelect
          value={value.provinceCode}
          onChange={handleProvinceChange}
          placeholder={provincePlaceholder}
          disabled={disabled}
          style={{ width: "100%" }}
        />
      </Col>
      <Col xs={24} sm={wardSpan}>
        <WardSelect
          provinceCode={value.provinceCode}
          value={value.wardCode}
          onChange={handleWardChange}
          placeholder={wardPlaceholder}
          disabled={disabled || !value.provinceCode}
          style={{ width: "100%" }}
        />
      </Col>
    </Row>
  );
};
